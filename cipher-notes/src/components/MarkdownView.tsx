"use client";

import { createContext, memo, useContext, useDeferredValue, useMemo, useRef, useState, type ComponentProps } from "react";
import Markdown, { defaultUrlTransform, type Components, type ExtraProps } from "react-markdown";
import remarkGfm from "remark-gfm";
import remarkBreaks from "remark-breaks";
import rehypeSlug from "rehype-slug";
import rehypeHighlight from "rehype-highlight";
import type { Element, ElementContent } from "hast";
import { Check, Copy } from "lucide-react";
import { ErrorBoundary } from "./ErrorBoundary";
import { preprocessWikiLinks } from "@/lib/markdown";
import { cn } from "@/lib/utils";

export interface MdHandlers {
  onToggleTask?: (lineIndex: number) => void;
  onOpenWiki?: (title: string) => void;
  wikiExists?: (title: string) => boolean;
}

const MdCtx = createContext<MdHandlers>({});

function urlTransform(url: string): string {
  return url.startsWith("wiki:") ? url : defaultUrlTransform(url);
}

function decodeTarget(raw: string): string {
  try {
    return decodeURIComponent(raw);
  } catch {
    return raw;
  }
}

function Anchor(props: ComponentProps<"a"> & ExtraProps) {
  const { href, children, title } = props;
  const ctx = useContext(MdCtx);
  if (href?.startsWith("wiki:")) {
    const target = decodeTarget(href.slice(5));
    const exists = ctx.wikiExists ? ctx.wikiExists(target) : true;
    return (
      <a
        href={`#wiki-${encodeURIComponent(target)}`}
        className={cn("wiki", !exists && "missing")}
        title={exists ? `Open “${target}”` : `Create “${target}”`}
        onClick={(e) => {
          e.preventDefault();
          ctx.onOpenWiki?.(target);
        }}
      >
        {children}
      </a>
    );
  }
  if (href?.startsWith("#")) {
    return (
      <a
        href={href}
        title={title}
        onClick={(e) => {
          e.preventDefault();
          const el = e.currentTarget.closest(".md")?.querySelector(`[id="${CSS.escape(decodeTarget(href.slice(1)))}"]`);
          el?.scrollIntoView({ behavior: "smooth", block: "start" });
        }}
      >
        {children}
      </a>
    );
  }
  return (
    <a href={href} title={title ?? href} target="_blank" rel="noopener noreferrer nofollow">
      {children}
    </a>
  );
}

function isChecked(node: Element | undefined): boolean {
  if (!node) return false;
  const scan = (kids: ElementContent[]): boolean | null => {
    for (const k of kids) {
      if (k.type !== "element") continue;
      if (k.tagName === "input") return k.properties?.checked === true;
      if (k.tagName === "p") {
        const r = scan(k.children);
        if (r !== null) return r;
      }
    }
    return null;
  };
  return scan(node.children) ?? false;
}

function ListItem(props: ComponentProps<"li"> & ExtraProps) {
  const { node, className, children } = props;
  const ctx = useContext(MdCtx);
  const isTask = typeof className === "string" && className.includes("task-list-item");
  if (!isTask) return <li className={className}>{children}</li>;
  const line = node?.position?.start.line;
  return (
    <li
      className={cn(className, isChecked(node) && "done")}
      onClick={(e) => {
        const t = e.target as HTMLElement;
        if (t instanceof HTMLInputElement && t.type === "checkbox" && line && ctx.onToggleTask) {
          e.stopPropagation();
          ctx.onToggleTask(line - 1);
        }
      }}
    >
      {children}
    </li>
  );
}

function TaskInput(props: ComponentProps<"input"> & ExtraProps) {
  const { type, checked } = props;
  const ctx = useContext(MdCtx);
  if (type !== "checkbox") return <input type={type} readOnly />;
  const interactive = !!ctx.onToggleTask;
  return (
    <input
      type="checkbox"
      checked={!!checked}
      disabled={!interactive}
      onChange={() => {
        /* handled by the parent <li> so we know the source line */
      }}
      aria-label={checked ? "Mark task as not done" : "Mark task as done"}
    />
  );
}

function Pre(props: ComponentProps<"pre"> & ExtraProps) {
  const { node, children } = props;
  const ref = useRef<HTMLPreElement>(null);
  const [copied, setCopied] = useState(false);
  let lang = "";
  const code = node?.children[0];
  if (code && code.type === "element") {
    const cls = code.properties?.className;
    if (Array.isArray(cls)) {
      const l = cls.find((c) => typeof c === "string" && c.startsWith("language-"));
      if (typeof l === "string") lang = l.slice(9);
    }
  }
  return (
    <pre ref={ref} className="group">
      <div className="absolute top-1.5 right-1.5 z-10 flex items-center gap-1.5">
        {lang && <span className="mono-label !text-[9px] opacity-70 group-hover:opacity-0">{lang}</span>}
        <button
          type="button"
          aria-label="Copy code"
          className="grid h-7 w-7 place-items-center rounded-md border border-line bg-panel text-muted opacity-0 transition hover:text-fg group-hover:opacity-100 focus-visible:opacity-100"
          onClick={async () => {
            const text = ref.current?.querySelector("code")?.textContent ?? "";
            try {
              await navigator.clipboard.writeText(text);
              setCopied(true);
              setTimeout(() => setCopied(false), 1400);
            } catch {
              /* clipboard blocked */
            }
          }}
        >
          {copied ? <Check size={13} className="text-accent" /> : <Copy size={13} />}
        </button>
      </div>
      {children}
    </pre>
  );
}

function Table(props: ComponentProps<"table"> & ExtraProps) {
  return (
    <div className="md-table">
      <table>{props.children}</table>
    </div>
  );
}

function Img(props: ComponentProps<"img"> & ExtraProps) {
  const { src, alt, title } = props;
  if (!src || typeof src !== "string") return null;
  // eslint-disable-next-line @next/next/no-img-element
  return <img src={src} alt={alt ?? ""} title={title} loading="lazy" decoding="async" referrerPolicy="no-referrer" />;
}

const components: Components = {
  a: Anchor,
  li: ListItem,
  input: TaskInput,
  pre: Pre,
  table: Table,
  img: Img,
};

const remarkPlugins = [remarkGfm, remarkBreaks];
const rehypePlugins = [rehypeSlug, rehypeHighlight];

const Rendered = memo(function Rendered({ source }: { source: string }) {
  return (
    <Markdown remarkPlugins={remarkPlugins} rehypePlugins={rehypePlugins} components={components} urlTransform={urlTransform}>
      {source}
    </Markdown>
  );
});

export const MarkdownView = memo(function MarkdownView({
  content,
  handlers,
  className,
}: {
  content: string;
  handlers: MdHandlers;
  className?: string;
}) {
  const deferred = useDeferredValue(content);
  const source = useMemo(() => preprocessWikiLinks(deferred), [deferred]);
  return (
    <MdCtx.Provider value={handlers}>
      <div className={cn("md", className)}>
        <ErrorBoundary
          resetKey={source}
          fallback={(err) => (
            <div className="rounded-lg border border-danger/30 bg-danger/5 p-4">
              <p className="mono-label mb-2 !text-danger">Render fault</p>
              <p className="mb-3 text-sm text-muted">{err.message}</p>
              <pre className="!m-0 max-h-80 overflow-auto p-3 font-mono text-xs whitespace-pre-wrap">{content}</pre>
            </div>
          )}
        >
          <Rendered source={source} />
        </ErrorBoundary>
      </div>
    </MdCtx.Provider>
  );
});
