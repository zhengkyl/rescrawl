import type { ComponentChildren, JSX } from "preact";
import { useLayoutEffect, useRef, useState } from "preact/hooks";
import { useApp } from "../context";
import { useNarrow } from "../hooks/useNarrow";
import "./drawer.css";

const SLIDE_MS = 240;
const EASING = "cubic-bezier(0.2, 0.8, 0.3, 1)";
// pulled down this far, it closes when let go
const PULL_PX = 90;
// less is a tap on the handle
const TAP_PX = 4;

const still = matchMedia("(prefers-reduced-motion: reduce)");

type HandleProps = JSX.HTMLAttributes<HTMLDivElement>;

// Slides a drawer up as it opens and down as it closes,
// and lets its handle pull it down.
// `moving`: the element that moves. Its --shut goes from
// 1 to 0 as it opens
// `height`: how far down it's shut
// `slides`: off, it opens and closes at once
// returns whether it shows, which it does until it's down
function useSlide({
  open,
  slides,
  moving,
  height,
  onClose,
}: {
  open: boolean;
  slides: boolean;
  moving: () => HTMLElement;
  height: () => number;
  onClose: () => void;
}) {
  // from opening until it's down
  const [up, setUp] = useState(false);
  const shown = open || up;
  const slide = useRef<Animation | null>(null);
  const pull = useRef<{ y: number; by: number; height: number } | null>(null);
  // a click comes after the pull
  const pulled = useRef(false);

  const at = (shut: number, height: number) => ({
    translate: `0 ${shut * height}px`,
    "--shut": `${shut}`,
  });
  // `from, to`: of --shut
  function move(from: number, to: number, height: number) {
    const el = moving();
    el.style.translate = "";
    el.style.removeProperty("--shut");
    slide.current?.cancel();
    slide.current = el.animate([at(from, height), at(to, height)], {
      duration: still.matches ? 0 : SLIDE_MS,
      easing: EASING,
      // stays down till it's gone
      fill: to > 0 ? "forwards" : "none",
    });
    return slide.current;
  }
  useLayoutEffect(() => {
    const p = pull.current;
    pull.current = null;
    setUp(open);
    if (!slides || !shown) return;
    const h = height();
    if (open) move(1, 0, h);
    else {
      setUp(true);
      move(p == null ? 0 : p.by / p.height, 1, h).onfinish = () => setUp(false);
    }
  }, [open]);
  useLayoutEffect(() => {
    if (!shown) slide.current?.cancel();
  }, [shown]);

  const handle: HandleProps = {
    onPointerDown: (e) => {
      if (e.button !== 0 || !open) return;
      e.currentTarget.setPointerCapture(e.pointerId);
      pull.current = { y: e.clientY, by: 0, height: height() };
      pulled.current = false;
    },
    onPointerMove: (e) => {
      const p = pull.current;
      if (p == null) return;
      p.by = Math.max(0, e.clientY - p.y);
      if (p.by > TAP_PX) pulled.current = true;
      if (!pulled.current) return;
      const { translate, "--shut": shut } = at(p.by / p.height, p.height);
      moving().style.translate = translate;
      moving().style.setProperty("--shut", shut);
    },
    onPointerUp: () => {
      const p = pull.current;
      if (p == null) return;
      setTimeout(() => (pulled.current = false));
      if (p.by > Math.min(PULL_PX, p.height / 2)) onClose();
      else {
        pull.current = null;
        if (pulled.current) move(p.by / p.height, 0, p.height);
      }
    },
    onPointerCancel: () => {
      const p = pull.current;
      pull.current = null;
      if (p != null && pulled.current) move(p.by / p.height, 0, p.height);
    },
    onClick: () => {
      if (!pulled.current) onClose();
    },
  };
  return { shown, handle };
}

// pulled down or tapped, it closes the drawer
function Handle({ title, handle }: { title?: string; handle: HandleProps }) {
  return (
    <div class="drawer-handle" {...handle}>
      <button aria-label="Close" />
      {title != null && <h2>{title}</h2>}
    </div>
  );
}

// the last children it had open, as it closes
function useLast(open: boolean, children: ComponentChildren) {
  const last = useRef(children);
  if (open) last.current = children;
  return last.current;
}

// A dialog, and a drawer on a phone. It closes on Escape
// and a press outside it.
// `top`: a tray on its top edge, in place of the title
// `topHeight`: how far down the dialog has it over the
// page's, on wide screens too
export function Dialog({
  id,
  title,
  top,
  topHeight,
  open,
  onClose,
  children,
}: {
  id: string;
  title: string;
  top?: ComponentChildren;
  topHeight?: (dialog: HTMLElement) => number;
  open: boolean;
  onClose: () => void;
  children: ComponentChildren;
}) {
  const { closingPress } = useApp();
  const narrow = useNarrow();
  const ref = useRef<HTMLDialogElement>(null);
  // before it slides, which measures it
  useLayoutEffect(() => {
    if (!open) return;
    if (!ref.current!.open) ref.current!.showModal();
    // not a button in it, which a stray Enter would press
    ref.current!.focus();
  }, [open]);
  const bodyRef = useRef<HTMLDivElement>(null);
  // the press began outside, so a stroke or a slider's
  // drag can end there
  const outside = useRef(false);
  const slides = narrow || topHeight != null;
  const { shown, handle } = useSlide({
    open,
    slides,
    moving: () => ref.current!,
    height: () => topHeight?.(ref.current!) ?? bodyRef.current!.offsetHeight,
    onClose,
  });
  useLayoutEffect(() => {
    if (!shown) ref.current!.close();
  }, [shown]);
  const content = useLast(open, children);
  const tray = useLast(open, top);
  return (
    <dialog
      id={id}
      class={`${narrow ? "drawer" : ""}${slides ? " slides" : ""}${open ? "" : " closing"}`}
      aria-label={title}
      tabIndex={-1}
      ref={ref}
      onCancel={(e) => {
        // a file picker's, or Escape
        if (e.target !== ref.current) return;
        e.preventDefault();
        onClose();
      }}
      onClose={onClose}
      onPointerDown={(e) => {
        outside.current = e.target === ref.current && closingPress.current !== e;
      }}
      onClick={(e) => {
        if (outside.current && e.target === ref.current) onClose();
      }}
    >
      {shown && (
        <>
          {tray}
          <div class="dialog-body" ref={bodyRef}>
            {narrow && <Handle title={top == null ? title : undefined} handle={handle} />}
            {content}
          </div>
        </>
      )}
    </dialog>
  );
}

// Under the tray on a phone, lifting it. The drawing
// still takes presses.
export function TrayDrawer({
  id,
  label,
  open,
  onClose,
  children,
}: {
  id: string;
  label: string;
  open: boolean;
  onClose: () => void;
  children: ComponentChildren;
}) {
  const ref = useRef<HTMLDivElement>(null);
  const { shown, handle } = useSlide({
    open,
    slides: true,
    moving: () => ref.current!.closest<HTMLElement>("#tray-wrap")!,
    height: () => ref.current!.offsetHeight,
    onClose,
  });
  const content = useLast(open, children);
  if (!shown) return null;
  return (
    <div id={id} class="tray-drawer" role="dialog" aria-label={label} ref={ref}>
      <Handle handle={handle} />
      {content}
    </div>
  );
}
