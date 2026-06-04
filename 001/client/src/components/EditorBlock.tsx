import { forwardRef, useRef, useEffect, useState } from "react";
import { cn } from "@/lib/utils";
import { CollaboratorCursor } from "./CollaboratorCursor";
import { useEditorStore } from "@/store/editor-store";
import type { CollaboratorState, DocumentBlock } from "@/types";

interface EditorBlockProps {
  block: DocumentBlock;
  content: string;
  isActive: boolean;
  onChange: (content: string) => void;
  onFocus: () => void;
  onKeyDown: (e: React.KeyboardEvent) => void;
}

const CHAR_WIDTH = 9.6;
const LINE_HEIGHT = 28;
const PADDING_X = 16;
const PADDING_Y = 12;

export const EditorBlock = forwardRef<HTMLDivElement, EditorBlockProps>(
  function EditorBlock(
    { block, content, isActive, onChange, onFocus, onKeyDown },
    ref
  ) {
    const contentRef = useRef<HTMLDivElement>(null);
    const [, setCaretPosition] = useState(0);

    const { collaborators } = useEditorStore();

    useEffect(() => {
      if (contentRef.current && contentRef.current.textContent !== content) {
        const selection = window.getSelection();
        const range = selection?.getRangeAt(0);
        const caretOffset = range?.startOffset || 0;
        contentRef.current.textContent = content;
        setCaretPosition(caretOffset);
      }
    }, [content]);

    const handleInput = (e: React.FormEvent<HTMLDivElement>) => {
      const newContent = e.currentTarget.textContent || "";
      onChange(newContent);
    };

    const getBlockCollaborators = (): CollaboratorState[] => {
      const result: CollaboratorState[] = [];
      collaborators.forEach((collab) => {
        if (collab.blockId === block.blockId) {
          result.push(collab);
        }
      });
      return result;
    };

    const blockCollaborators = getBlockCollaborators();

    const getBlockStyle = () => {
      switch (block.type) {
        case "heading":
          return "text-3xl font-bold text-white mb-4";
        case "list":
          return "text-base text-gray-200 mb-2 list-disc pl-6";
        case "paragraph":
        default:
          return "text-base text-gray-200 mb-3 leading-relaxed";
      }
    };

    return (
      <div
        className={cn(
          "group relative rounded-lg transition-all duration-200",
          isActive
            ? "bg-gray-800/50 ring-1 ring-teal-500/30"
            : "hover:bg-gray-800/30"
        )}
      >
        <div
          ref={ref}
          className={cn(
            "relative outline-none min-h-[28px]",
            getBlockStyle(),
            "py-3 px-4"
          )}
          style={{
            fontFamily:
              block.type === "heading"
                ? "'Noto Sans SC', sans-serif"
                : "'JetBrains Mono', monospace",
          }}
          contentEditable
          suppressContentEditableWarning
          onInput={handleInput}
          onFocus={onFocus}
          onKeyDown={onKeyDown}
          data-placeholder={
            block.type === "heading"
              ? "输入标题..."
              : block.type === "list"
                ? "列表项..."
                : "输入内容..."
          }
        >
          {content}
        </div>

        {blockCollaborators.map((collab) => (
          <CollaboratorCursor
            key={collab.displayName}
            collaborator={collab}
            charWidth={CHAR_WIDTH}
            lineHeight={LINE_HEIGHT}
            paddingX={PADDING_X}
            paddingY={PADDING_Y}
          />
        ))}

        <style>{`
          [contenteditable]:empty:before {
            content: attr(data-placeholder);
            color: #6b7280;
            pointer-events: none;
          }
        `}</style>
      </div>
    );
  }
);
