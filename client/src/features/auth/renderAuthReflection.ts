import { Mesh, OrthographicCamera, PlaneGeometry, Scene, ShaderMaterial, WebGLRenderer } from 'three';

export function renderAuthReflection(canvas: HTMLCanvasElement, direction: number, startedAt: number, durationMs: number) {
  const context = canvas.getContext('webgl2', { alpha: true, antialias: false });
  if (!context) return;

  const renderer = new WebGLRenderer({ canvas, context, alpha: true, antialias: false });
  renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.5));
  const scene = new Scene();
  const camera = new OrthographicCamera(-1, 1, 1, -1, 0, 1);
  const geometry = new PlaneGeometry(2, 2);
  const progressUniform = { value: 0 };
  const material = new ShaderMaterial({
    transparent: true,
    depthTest: false,
    uniforms: {
      progress: progressUniform,
      direction: { value: direction },
    },
    vertexShader: `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `,
    fragmentShader: `
      varying vec2 vUv;
      uniform float progress;
      uniform float direction;
      void main() {
        float x = direction > 0.0 ? vUv.x : 1.0 - vUv.x;
        float band = x + vUv.y * 0.2 - mix(-0.3, 1.5, progress);
        float reflection = exp(-band * band * 48.0);
        float envelope = sin(progress * 3.14159265);
        gl_FragColor = vec4(0.82, 0.92, 1.0, reflection * envelope * 0.08);
      }
    `,
  });
  scene.add(new Mesh(geometry, material));

  let frame = 0;
  let disposed = false;
  const dispose = () => {
    if (disposed) return;
    disposed = true;
    cancelAnimationFrame(frame);
    geometry.dispose();
    material.dispose();
    renderer.clear();
    renderer.dispose();
  };
  const render = (now: number) => {
    const progress = Math.min((now - startedAt) / durationMs, 1);
    renderer.setSize(canvas.clientWidth, canvas.clientHeight, false);
    progressUniform.value = progress;
    renderer.render(scene, camera);
    if (progress < 1) frame = requestAnimationFrame(render);
    else dispose();
  };
  frame = requestAnimationFrame(render);
  return {
    dispose,
    release: () => {
      dispose();
      context.getExtension('WEBGL_lose_context')?.loseContext();
    },
  };
}
