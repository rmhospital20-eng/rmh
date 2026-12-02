'use client';
import { useCallback, useEffect, useId, useLayoutEffect, useRef, useState, type ReactNode } from 'react';
import { flushSync } from 'react-dom';
import { useLanguage } from '@hms/ui';
import type { MediaStory } from '../lib/media-contract';

/** A conveyor of the real cards: rotate their order only after a whole card leaves the viewport. */
export function LoopingMediaRail({
  stories,
  autoPlay,
  renderCard,
}: {
  stories: MediaStory[];
  autoPlay: boolean;
  renderCard: (story: MediaStory) => ReactNode;
}) {
  const language = useLanguage(),
    id = useId();
  const stage = useRef<HTMLDivElement>(null),
    viewport = useRef<HTMLDivElement>(null),
    track = useRef<HTMLDivElement>(null);
  const geometry = useRef({ step: 0, offset: 0, head: 0, remaining: 0 });
  const touch = useRef<number | null>(null);
  const [head, setHead] = useState(0),
    [scrollable, setScrollable] = useState(false),
    [manual, setManual] = useState(false);
  const [reduced, setReduced] = useState(true),
    [visible, setVisible] = useState(false),
    [pageVisible, setPageVisible] = useState(true);
  const [hovered, setHovered] = useState(false),
    [focused, setFocused] = useState(false),
    [stopped, setStopped] = useState(false);
  const count = stories.length;
  const position = useCallback(
    (distance: number) => {
      const g = geometry.current;
      if (!g.step || !count) return;
      g.offset += distance;
      let next = g.head;
      while (g.offset >= g.step) {
        g.offset -= g.step;
        next = (next + 1) % count;
      }
      while (g.offset < 0) {
        g.offset += g.step;
        next = (next - 1 + count) % count;
      }
      if (next !== g.head) {
        g.head = next;
        // Commit the reorder before this animation frame is painted; no clones or rewind are needed.
        flushSync(() => setHead(next));
      }
      if (track.current) track.current.style.transform = `translate3d(${-g.offset}px, 0, 0)`;
    },
    [count],
  );
  useLayoutEffect(() => {
    if (track.current) track.current.style.transform = `translate3d(${-geometry.current.offset}px, 0, 0)`;
  }, [head]);
  useEffect(() => {
    const v = viewport.current;
    if (!v) return;
    const observer = new ResizeObserver(() => {
      const card = track.current?.firstElementChild;
      if (!card) return;
      const width = card.getBoundingClientRect().width;
      geometry.current.step = width + 24;
      geometry.current.offset = 0;
      geometry.current.remaining = 0;
      setManual(false);
      if (track.current) track.current.style.transform = 'translate3d(0,0,0)';
      setScrollable(count * (width + 24) - 24 > v.clientWidth + 4);
    });
    observer.observe(v);
    return () => observer.disconnect();
  }, [count]);
  useEffect(() => {
    const query = window.matchMedia('(prefers-reduced-motion: reduce)');
    const motion = () => setReduced(query.matches),
      visibility = () => setPageVisible(!document.hidden);
    motion();
    visibility();
    query.addEventListener('change', motion);
    document.addEventListener('visibilitychange', visibility);
    const observer = new IntersectionObserver(([entry]) => setVisible(entry.isIntersecting), {
      threshold: 0.15,
    });
    if (stage.current) observer.observe(stage.current);
    return () => {
      query.removeEventListener('change', motion);
      document.removeEventListener('visibilitychange', visibility);
      observer.disconnect();
    };
  }, []);
  const running =
    autoPlay && scrollable && !reduced && visible && pageVisible && !hovered && !focused && !stopped;
  useEffect(() => {
    if (!running && !manual) return;
    let frame = 0,
      previous: number | null = null;
    const advance = (time: number) => {
      const elapsed = previous === null ? 0 : Math.min(32, time - previous);
      previous = time;
      const g = geometry.current;
      if (g.remaining) {
        const delta = Math.sign(g.remaining) * Math.min(Math.abs(g.remaining), (g.step * elapsed) / 340);
        g.remaining -= delta;
        position(delta);
        if (Math.abs(g.remaining) < 0.01) {
          g.remaining = 0;
          setManual(false);
        }
      } else if (running) position((24 * elapsed) / 1000);
      frame = window.requestAnimationFrame(advance);
    };
    frame = window.requestAnimationFrame(advance);
    return () => window.cancelAnimationFrame(frame);
  }, [running, manual, position]);
  const move = (direction: number) => {
    if (!scrollable) return;
    if (reduced) {
      position(direction * geometry.current.step);
      return;
    }
    geometry.current.remaining = direction * geometry.current.step;
    setManual(true);
  };
  const ordered = [...stories.slice(head), ...stories.slice(0, head)];
  return (
    <div
      className="media-carousel-stage"
      ref={stage}
      data-rotating={running ? 'true' : 'false'}
      data-head={head}
      onMouseEnter={() => setHovered(true)}
      onMouseLeave={() => {
        setHovered(false);
        if (!document.activeElement?.matches(':focus-visible')) setFocused(false);
      }}
      onFocusCapture={(e) => {
        setFocused(true);
        const card = (e.target as HTMLElement).closest<HTMLElement>('[data-story]');
        if (card && viewport.current) {
          viewport.current.scrollLeft = 0;
          const box = card.getBoundingClientRect(),
            bounds = viewport.current.getBoundingClientRect();
          if (box.left < bounds.left - 1 || box.right > bounds.right + 1) {
            const index = stories.findIndex((s) => s.slug === card.dataset.story);
            if (index >= 0) {
              geometry.current.offset = 0;
              geometry.current.head = index;
              setHead(index);
            }
          }
        }
      }}
      onBlurCapture={(e) => {
        if (!e.currentTarget.contains(e.relatedTarget)) setFocused(false);
      }}
    >
      {scrollable && (
        <button
          type="button"
          className="media-side-arrow media-side-previous"
          onClick={() => move(-1)}
          aria-label={language === 'hi' ? 'पिछला विवरण' : 'Previous story'}
          aria-controls={id}
        >
          ‹
        </button>
      )}
      <div
        className="media-rail"
        id={id}
        ref={viewport}
        tabIndex={0}
        role="region"
        aria-label={
          language === 'hi'
            ? 'मीडिया विवरण; तीर कुंजियों से देखें, स्पेस से गति रोकें'
            : 'Media stories; use arrow keys to browse, Space to stop motion'
        }
        onKeyDown={(e) => {
          if (e.target !== e.currentTarget) return;
          if (['ArrowLeft', 'ArrowRight'].includes(e.key)) {
            e.preventDefault();
            move(e.key === 'ArrowLeft' ? -1 : 1);
          }
          if (e.key === ' ') {
            e.preventDefault();
            setStopped((s) => !s);
          }
        }}
        onPointerDown={(e) => {
          if (e.pointerType === 'touch') {
            touch.current = e.clientX;
            setHovered(true);
          }
        }}
        onPointerUp={(e) => {
          if (touch.current !== null) {
            const delta = e.clientX - touch.current;
            touch.current = null;
            if (Math.abs(delta) > 30) move(delta < 0 ? 1 : -1);
            setHovered(false);
          }
        }}
        onPointerCancel={() => {
          touch.current = null;
          setHovered(false);
        }}
      >
        <div className="media-track" ref={track}>
          {ordered.map((story) => (
            <div className="media-track-item" key={story.slug} data-story={story.slug}>
              {renderCard(story)}
            </div>
          ))}
        </div>
      </div>
      {scrollable && (
        <button
          type="button"
          className="media-side-arrow media-side-next"
          onClick={() => move(1)}
          aria-label={language === 'hi' ? 'अगला विवरण' : 'Next story'}
          aria-controls={id}
        >
          ›
        </button>
      )}
    </div>
  );
}
