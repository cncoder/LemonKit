import { useState, useEffect, useRef, useMemo } from "react";
import type { Tab } from "../App";
import { Search } from "lucide-react";

// R421: 命令面板 — Cmd+K / Ctrl+K 打开
// 28 页 sidebar 鼠标点累, 键盘流畅切换是 dev 标配 (VS Code/Slack/Linear 风格)
export interface CommandItem {
  id: Tab;
  label: string;
  group: string;
  icon: React.ReactNode;
  /** 可选别名: 让搜索 "bedrock" 也能命中 "Bedrock 用量" */
  keywords?: string[];
}

interface Props {
  open: boolean;
  onClose: () => void;
  onSelect: (id: Tab) => void;
  items: CommandItem[];
}

// R421: 简单 fuzzy match — 子序列, 大小写不敏感
function fuzzyScore(query: string, target: string): number {
  if (!query) return 1;
  const q = query.toLowerCase();
  const t = target.toLowerCase();
  // 完全包含 = 高分
  if (t.includes(q)) {
    return 100 - t.indexOf(q); // 越靠前分越高
  }
  // 子序列 fallback
  let qi = 0;
  for (let ti = 0; ti < t.length && qi < q.length; ti++) {
    if (t[ti] === q[qi]) qi++;
  }
  return qi === q.length ? 50 - q.length : 0;
}

export function CommandPalette({ open, onClose, onSelect, items }: Props) {
  const [query, setQuery] = useState("");
  const [highlighted, setHighlighted] = useState(0);
  const inputRef = useRef<HTMLInputElement>(null);

  // R421: open 时 focus 输入框 + reset state
  useEffect(() => {
    if (open) {
      setQuery("");
      setHighlighted(0);
      // 微延迟让 DOM 准备好
      requestAnimationFrame(() => inputRef.current?.focus());
    }
  }, [open]);

  // R421: 排序 + 过滤
  const filtered = useMemo(() => {
    if (!query) return items;
    return items
      .map((item) => {
        const labelScore = fuzzyScore(query, item.label);
        const groupScore = fuzzyScore(query, item.group) * 0.3;
        const kwScore = (item.keywords || []).reduce(
          (s, k) => Math.max(s, fuzzyScore(query, k) * 0.7),
          0
        );
        return { item, score: Math.max(labelScore, groupScore, kwScore) };
      })
      .filter((x) => x.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((x) => x.item);
  }, [query, items]);

  // R421: 键盘导航
  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") {
        e.preventDefault();
        onClose();
      } else if (e.key === "ArrowDown") {
        e.preventDefault();
        setHighlighted((h) => Math.min(filtered.length - 1, h + 1));
      } else if (e.key === "ArrowUp") {
        e.preventDefault();
        setHighlighted((h) => Math.max(0, h - 1));
      } else if (e.key === "Enter") {
        e.preventDefault();
        const item = filtered[highlighted];
        if (item) {
          onSelect(item.id);
          onClose();
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, filtered, highlighted, onSelect, onClose]);

  // R421: highlighted 越界 reset
  useEffect(() => {
    if (highlighted >= filtered.length) setHighlighted(0);
  }, [filtered.length, highlighted]);

  if (!open) return null;

  return (
    <div
      className="fixed inset-0 z-[100] flex items-start justify-center pt-[15vh] bg-black/30 backdrop-blur-sm"
      onClick={onClose}
    >
      <div
        className="bg-white rounded-xl shadow-2xl w-[520px] max-h-[60vh] flex flex-col overflow-hidden border border-gray-200"
        onClick={(e) => e.stopPropagation()}
      >
        <div className="flex items-center gap-2 px-4 py-3 border-b border-gray-100">
          <Search size={16} className="text-gray-400 shrink-0" />
          <input
            ref={inputRef}
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder="搜索页面... (↑↓ 选择, Enter 跳转, Esc 关闭)"
            className="flex-1 bg-transparent outline-none text-[14px] placeholder:text-gray-400"
          />
          <kbd className="text-[10px] px-1.5 py-0.5 rounded bg-gray-100 text-gray-500 font-mono">Esc</kbd>
        </div>
        <div className="flex-1 overflow-y-auto">
          {filtered.length === 0 ? (
            <div className="px-4 py-8 text-center text-sm text-gray-400">
              没有匹配的页面
            </div>
          ) : (
            <div className="py-1">
              {filtered.map((item, i) => (
                <button
                  key={item.id}
                  onClick={() => {
                    onSelect(item.id);
                    onClose();
                  }}
                  onMouseEnter={() => setHighlighted(i)}
                  className={`w-full flex items-center gap-3 px-4 py-2 text-left text-[13px] transition ${
                    i === highlighted ? "bg-blue-50 text-blue-700" : "text-gray-700 hover:bg-gray-50"
                  }`}
                >
                  <span className="shrink-0 text-gray-400">{item.icon}</span>
                  <span className="flex-1 truncate">{item.label}</span>
                  <span className="text-[10px] text-gray-400 shrink-0">{item.group}</span>
                </button>
              ))}
            </div>
          )}
        </div>
        <div className="px-3 py-1.5 border-t border-gray-100 text-[10px] text-gray-400 flex items-center justify-between">
          <span>共 {filtered.length} 个匹配</span>
          <span>
            <kbd className="px-1 py-0.5 rounded bg-gray-100 font-mono">↑↓</kbd> 选择 ·{" "}
            <kbd className="px-1 py-0.5 rounded bg-gray-100 font-mono">⏎</kbd> 跳转
          </span>
        </div>
      </div>
    </div>
  );
}
