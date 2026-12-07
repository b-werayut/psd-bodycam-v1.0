import { useLayoutEffect, useRef, type CSSProperties } from 'react';
import { NavLink, useLocation } from 'react-router-dom';

import type { TranslationKey } from '@/i18n/locales/th';
import { useLanguage } from '@/i18n/useLanguage';
import { isNavItemActive, type NavGroupId, type NavItem } from '@/app/nav';
import { BRANCH_INDENT, branchGeometry } from './branchedNavRules';

export type BranchedNavGroup = { id: NavGroupId; labelKey: TranslationKey; items: NavItem[] };

const MARKER_HEIGHT = 16;

export function BranchedNav({
  groups,
  rowHeight,
  onNavigate,
}: {
  groups: BranchedNavGroup[];
  rowHeight: number;
  onNavigate?: (() => void) | undefined;
}) {
  const { t } = useLanguage();
  const { pathname } = useLocation();
  const rootRef = useRef<HTMLDivElement>(null);
  const headRefs = useRef<Array<HTMLHeadingElement | null>>([]);
  const markerRef = useRef<HTMLSpanElement>(null);
  const previousActiveGroupRef = useRef<NavGroupId | null>(null);

  const activeIndex = groups.findIndex((group) =>
    group.items.some((item) => isNavItemActive(item, pathname)),
  );
  const activeGroupId = groups[activeIndex]?.id ?? null;
  const markerShown = activeGroupId !== null;

  useLayoutEffect(() => {
    const place = (glide: boolean) => {
      const marker = markerRef.current;
      if (!marker) return;
      const head = activeIndex >= 0 ? headRefs.current[activeIndex] : null;
      const on = markerShown && head;
      if (!glide) marker.style.transition = 'none';
      if (on) marker.style.top = `${head.offsetTop + (head.offsetHeight - MARKER_HEIGHT) / 2}px`;
      marker.toggleAttribute('data-on', Boolean(on));
      if (!glide) {
        void marker.offsetHeight;
        marker.style.transition = '';
      }
    };
    const wasVisible = markerRef.current?.hasAttribute('data-on');
    place(Boolean(wasVisible && previousActiveGroupRef.current !== activeGroupId));
    previousActiveGroupRef.current = activeGroupId;
    if (typeof ResizeObserver === 'undefined' || !rootRef.current) return undefined;
    let first = true;
    const observer = new ResizeObserver(() => {
      if (first) {
        first = false;
        return;
      }
      place(false);
    });
    observer.observe(rootRef.current);
    return () => observer.disconnect();
  }, [activeIndex, activeGroupId, markerShown, groups, rowHeight]);

  const style: CSSProperties & { '--bn-row': string; '--bn-indent': string } = {
    '--bn-row': `${rowHeight}px`,
    '--bn-indent': `${BRANCH_INDENT}px`,
  };
  return (
    <div
      ref={rootRef}
      className="branched-nav"
      style={style}
    >
      <span ref={markerRef} className="branched-nav__marker" aria-hidden="true" />
      {groups.map((group, index) => {
        const geometry = branchGeometry(group.items.length, rowHeight);
        const activeRow = group.items.findIndex((item) => isNavItemActive(item, pathname));
        return (
          <div key={group.id} className="branched-nav__section">
            <h2
              ref={(node) => {
                headRefs.current[index] = node;
              }}
              className="branched-nav__head"
            >
              <span className="text-caption font-semibold">{t(group.labelKey)}</span>
            </h2>
            <div className="branched-nav__tree" style={{ height: geometry.height }}>
              <svg
                className="branched-nav__lines"
                width={BRANCH_INDENT}
                height={geometry.height}
                aria-hidden="true"
              >
                <path className="branched-nav__base" d={geometry.trunk} />
                {geometry.branches.map((d, k) => (
                  <path key={`base-${k}`} className="branched-nav__base" d={d} />
                ))}
                {geometry.reaches.map((d, k) => (
                  <path
                    key={`reach-${k}`}
                    className="branched-nav__reach"
                    data-active={k === activeRow ? '' : undefined}
                    d={d}
                    style={{
                      strokeDasharray: geometry.lengths[k],
                      strokeDashoffset: k === activeRow ? 0 : geometry.lengths[k],
                    }}
                  />
                ))}
              </svg>
              {group.items.map((item) => (
                <BranchedNavRow
                  key={item.labelKey}
                  item={item}
                  onNavigate={onNavigate}
                />
              ))}
            </div>
          </div>
        );
      })}
    </div>
  );
}

function BranchedNavRow({
  item,
  onNavigate,
}: {
  item: NavItem;
  onNavigate?: (() => void) | undefined;
}) {
  const { t } = useLanguage();
  const label = t(item.labelKey);
  const icon = <item.icon aria-hidden="true" size={16} strokeWidth={1.5} />;

  if (!item.to) {
    return (
      <span
        role="link"
        aria-disabled="true"
        aria-label={t('navigation.itemUnavailable', { label })}
        title={t('navigation.unavailable')}
        className="branched-nav__item"
        data-disabled=""
      >
        <span className="branched-nav__icon">{icon}</span>
        <span className="branched-nav__label">{label}</span>
      </span>
    );
  }

  return (
    <NavLink viewTransition
      to={item.to}
      end={item.end ?? false}
      aria-label={label}
      {...(onNavigate ? { onClick: onNavigate } : {})}
      className="branched-nav__item"
    >
      <span className="branched-nav__icon">{icon}</span>
      <span className="branched-nav__label">{label}</span>
    </NavLink>
  );
}
