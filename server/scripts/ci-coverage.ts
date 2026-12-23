import { spawnSync, type SpawnSyncReturns } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { existsSync, readFileSync, rmSync } from 'node:fs';
import { join, relative } from 'node:path';
import { createCoverageMap, type CoverageMapData, type CoverageSummary } from 'istanbul-lib-coverage';
import { createContext } from 'istanbul-lib-report';
import { create as createReport } from 'istanbul-reports';
import { isRecord } from '../src/common/validation/record';
import { errorMessage } from '../src/common/errors/describe-error';

const ROOT = join(__dirname, '..');
const POSTGRES_IMAGE = process.env.CI_POSTGRES_IMAGE || 'postgres:16-alpine';
const REDIS_IMAGE = process.env.CI_REDIS_IMAGE || 'redis:7-alpine';
const READY_TIMEOUT_MS = 90_000;
const COVERAGE_THRESHOLD = 100;
const COVERAGE_METRICS = ['statements', 'branches', 'functions', 'lines'] as const;
const SUITE_COVERAGE = {
  unit: join(ROOT, 'coverage', 'unit', 'coverage-final.json'),
  integration: join(ROOT, 'coverage', 'integration', 'coverage-final.json'),
};

const containers: string[] = [];

type RunOptions = { env?: NodeJS.ProcessEnv; capture?: boolean };

function run(
  command: string,
  args: string[],
  { env = process.env, capture = false }: RunOptions = {},
): SpawnSyncReturns<string> {
  const result = spawnSync(command, args, {
    cwd: ROOT,
    env,
    stdio: capture ? ['ignore', 'pipe', 'pipe'] : 'inherit',
    encoding: 'utf8',
    shell: process.platform === 'win32',
  });
  if (result.error) throw result.error;
  return result;
}

function docker(args: string[]): string {
  const result = run('docker', args, { capture: true });
  if (result.status !== 0) {
    throw new Error(`docker ${args.join(' ')} failed: ${(result.stderr || result.stdout).trim()}`);
  }
  return result.stdout.trim();
}

function startContainer(image: string, name: string, port: number, extraArgs: string[]): number {
  console.log(`- start ${image} (${name})`);
  docker(['run', '-d', '--rm', '--name', name, '-p', `127.0.0.1::${port}`, ...extraArgs, image]);
  containers.push(name);
  const mapped = docker(['port', name, `${port}/tcp`]).split(/\r?\n/)[0] ?? '';
  return Number(mapped.slice(mapped.lastIndexOf(':') + 1));
}

function blockFor(ms: number): void {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

function waitUntil(label: string, probe: () => boolean): void {
  const deadline = Date.now() + READY_TIMEOUT_MS;
  while (Date.now() < deadline) {
    if (probe()) return;
    blockFor(1000);
  }
  throw new Error(`${label} was not ready within ${READY_TIMEOUT_MS / 1000} seconds`);
}

function startServices(): NodeJS.ProcessEnv {
  const suffix = `${process.pid}-${Date.now()}`;
  const pgName = `bwc-ci-postgres-${suffix}`;
  const redisName = `bwc-ci-redis-${suffix}`;
  const pgPassword = randomBytes(16).toString('hex');
  const pgPort = startContainer(POSTGRES_IMAGE, pgName, 5432, ['-e', `POSTGRES_PASSWORD=${pgPassword}`]);
  const redisPort = startContainer(REDIS_IMAGE, redisName, 6379, []);

  waitUntil(
    'postgres',
    () => run('docker', ['exec', pgName, 'pg_isready', '-h', '127.0.0.1', '-U', 'postgres'], { capture: true }).status === 0,
  );
  waitUntil(
    'redis',
    () => run('docker', ['exec', redisName, 'redis-cli', 'ping'], { capture: true }).stdout?.trim() === 'PONG',
  );

  const dbUrl = (database: string): string => {
    const url = new URL(`postgres://127.0.0.1:${pgPort}/${database}`);
    url.username = 'postgres';
    url.password = pgPassword;
    return url.toString();
  };
  return {
    DATABASE_URL: dbUrl('bwc_ci'),
    DATABASE_URL_TEST: dbUrl('bwc_ci_test'),
    REDIS_URL: `redis://127.0.0.1:${redisPort}`,
  };
}

function stopServices(): void {
  for (const name of containers.splice(0)) {
    run('docker', ['rm', '-f', name], { capture: true });
  }
}

function serviceEnv(): NodeJS.ProcessEnv {
  if (process.env.DATABASE_URL_TEST && process.env.REDIS_URL) {
    console.log('- using the DATABASE_URL_TEST / REDIS_URL already set');
    return {};
  }
  return startServices();
}

function vitest(label: string, configArgs: string[], coverageDir: string, junitFile: string, env: NodeJS.ProcessEnv): boolean {
  console.log(`\n=== ${label} ===`);
  const result = run(
    'npx',
    [
      'vitest',
      'run',
      ...configArgs,
      '--coverage',
      '--coverage.reporter=json',
      `--coverage.reportsDirectory=${coverageDir}`,
      '--reporter=default',
      '--reporter=junit',
      `--outputFile=${junitFile}`,
    ],
    { env },
  );
  return result.status === 0;
}

function belowThreshold(summary: CoverageSummary): string[] {
  return COVERAGE_METRICS.filter((metric) => summary[metric].pct < COVERAGE_THRESHOLD).map(
    (metric) => `${metric} ${summary[metric].pct}%`,
  );
}

function isCoverageMapData(value: unknown): value is CoverageMapData {
  return isRecord(value) && Object.values(value).every((entry) => isRecord(entry) && isRecord(entry.statementMap));
}

function mergeCoverage(): string[] {
  const map = createCoverageMap({});
  for (const [label, file] of Object.entries(SUITE_COVERAGE)) {
    if (!existsSync(file)) {
      console.warn(`[!] no ${label} coverage (${file}), so the merged report misses it`);
      continue;
    }
    const coverage: unknown = JSON.parse(readFileSync(file, 'utf8'));
    if (!isCoverageMapData(coverage)) throw new Error(`${file} is not an istanbul coverage file`);
    map.merge(coverage);
  }

  const dir = join(ROOT, 'coverage');
  for (const stale of ['lcov.info', 'cobertura-coverage.xml', 'lcov-report']) {
    rmSync(join(dir, stale), { recursive: true, force: true });
  }
  const context = createContext({ dir, coverageMap: map, defaultSummarizer: 'nested' });
  createReport('lcov', { projectRoot: ROOT }).execute(context);
  createReport('cobertura', { projectRoot: ROOT }).execute(context);
  createReport('text-summary').execute(context);

  const shortfalls = map.files().flatMap((file) => {
    const missing = belowThreshold(map.fileCoverageFor(file).toSummary());
    return missing.length ? [`${relative(ROOT, file)}: ${missing.join(', ')}`] : [];
  });
  for (const line of shortfalls) console.warn(`[!] ${line}`);
  return belowThreshold(map.getCoverageSummary());
}

function main(): void {
  const env = { ...process.env, ...serviceEnv() };

  console.log('\n=== prepare the test database ===');
  if (run('npm', ['run', 'db:prepare:test'], { env }).status !== 0) {
    throw new Error('db:prepare:test failed');
  }

  const unitOk = vitest('unit tests', [], 'coverage/unit', 'test-results/junit.xml', env);
  const integrationOk = vitest(
    'integration tests',
    ['--config', 'vitest.integration.config.ts'],
    'coverage/integration',
    'test-results/integration-junit.xml',
    env,
  );

  console.log('\n=== merged unit + integration coverage ===');
  const coverageShortfall = mergeCoverage();

  if (!unitOk || !integrationOk) {
    throw new Error(
      `tests failed (unit: ${unitOk ? 'pass' : 'fail'}, integration: ${integrationOk ? 'pass' : 'fail'})`,
    );
  }
  if (coverageShortfall.length) {
    throw new Error(`coverage below ${COVERAGE_THRESHOLD}%: ${coverageShortfall.join(', ')}`);
  }
}

for (const signal of ['SIGINT', 'SIGTERM'] as const) {
  process.on(signal, () => {
    stopServices();
    process.exit(1);
  });
}

try {
  main();
} catch (error) {
  console.error(`\n[!] ${errorMessage(error)}`);
  process.exitCode = 1;
} finally {
  stopServices();
}
