import { useState, useRef, useEffect, useCallback } from "react";
import { Plus, Type, List, Heading1 } from "lucide-react";
import { EditorBlock } from "./EditorBlock";
import { useEditorStore } from "@/store/editor-store";
import { useRoomStore } from "@/store/room-store";
import { useCollaboration } from "@/hooks/useCollaboration";
import { cn } from "@/lib/utils";
import type { Operation } from "@/types";

export function DocumentEditor() {
  const {
    document,
    documentVersion,
    activeBlockId,
    initDocument,
    insertText,
    deleteText,
    addBlock,
    setActiveBlock,
    setCursorPosition,
  } = useEditorStore();

  const { userId, symmetricKey } = useRoomStore();
  const { sendOperation, sendCursor } = useCollaboration();

  const [blockContents, setBlockContents] = useState<Record<string, string>>({});
  const blockRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const lastContentRef = useRef<Record<string, string>>({});

  useEffect(() => {
    if (!document && userId) {
      initDocument(userId);
    }
  }, [document, userId, initDocument]);

  useEffect(() => {
    if (document) {
      const newContents: Record<string, string> = {};
      for (const blockId of document.getBlockIds()) {
        newContents[blockId] = document.getBlockContent(blockId);
      }
      setBlockContents(newContents);
      lastContentRef.current = newContents;
    }
  }, [document, documentVersion]);

  const handleSendOperation = useCallback(
    async (op: Operation | Operation[]) => {
      if (!symmetricKey) return;

      const ops = Array.isArray(op) ? op : [op];
      for (const operation of ops) {
        await sendOperation(operation);
      }
    },
    [symmetricKey, sendOperation]
  );

  const handleBlockChange = useCallback(
    (blockId: string, newContent: string) => {
      if (!document) return;

      const oldContent = lastContentRef.current[blockId] || "";
      const minLen = Math.min(oldContent.length, newContent.length);

      let diffStart = 0;
      while (
        diffStart < minLen &&
        oldContent[diffStart] === newContent[diffStart]
      ) {
        diffStart++;
      }

      let diffEndOld = oldContent.length;
      let diffEndNew = newContent.length;
      while (
        diffEndOld > diffStart &&
        diffEndNew > diffStart &&
        oldContent[diffEndOld - 1] === newContent[diffEndNew - 1]
      ) {
        diffEndOld--;
        diffEndNew--;
      }

      const deletedLength = diffEndOld - diffStart;
      const insertedText = newContent.slice(diffStart, diffEndNew);

      if (deletedLength > 0) {
        const deleteOps = deleteText(blockId, diffStart, deletedLength);
        handleSendOperation(deleteOps);
      }

      if (insertedText.length > 0) {
        const insertOp = insertText(blockId, diffStart, insertedText);
        if (insertOp) {
          handleSendOperation(insertOp);
        }
      }

      lastContentRef.current[blockId] = newContent;
      setBlockContents((prev) => ({ ...prev, [blockId]: newContent }));
    },
    [document, deleteText, insertText, handleSendOperation]
  );

  const handleBlockFocus = useCallback(
    (blockId: string) => {
      setActiveBlock(blockId);
    },
    [setActiveBlock]
  );

  const handleBlockKeyDown = useCallback(
    (e: React.KeyboardEvent, blockId: string) => {
      if (!document) return;

      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();

        const selection = window.getSelection();
        const range = selection?.getRangeAt(0);
        const caretOffset = range?.startOffset || 0;
        setCursorPosition(caretOffset);

        const blockType = document.getBlockType(blockId) || "paragraph";
        const newBlockId = addBlock("paragraph", blockId);

        if (symmetricKey) {
          sendCursor(newBlockId, 0, 0);
        }

        setTimeout(() => {
          const newBlockEl = blockRefs.current[newBlockId];
          if (newBlockEl) {
            newBlockEl.focus();
          }
        }, 0);
      }

      if (e.key === "Backspace") {
        const content = blockContents[blockId] || "";
        const selection = window.getSelection();
        const caretOffset = selection?.getRangeAt(0).startOffset || 0;

        if (caretOffset === 0 && content.length === 0) {
          const blockIds = document.getBlockIds();
          const currentIndex = blockIds.indexOf(blockId);

          if (currentIndex > 0) {
            e.preventDefault();
            const prevBlockId = blockIds[currentIndex - 1];
            setTimeout(() => {
              const prevBlockEl = blockRefs.current[prevBlockId];
              if (prevBlockEl) {
                prevBlockEl.focus();
                const range = window.document.createRange();
                const sel = window.getSelection();
                range.selectNodeContents(prevBlockEl);
                range.collapse(false);
                sel?.removeAllRanges();
                sel?.addRange(range);
              }
            }, 0);
          }
        }
      }

      if (e.ctrlKey && e.key === "h") {
        e.preventDefault();
        addBlock("heading", blockId);
      }

      if (e.ctrlKey && e.key === "l") {
        e.preventDefault();
        addBlock("list", blockId);
      }
    },
    [
      document,
      blockContents,
      addBlock,
      setCursorPosition,
      symmetricKey,
      sendCursor,
    ]
  );

  const handleAddBlock = (type: "heading" | "paragraph" | "list") => {
    const blockId = addBlock(type, activeBlockId || undefined);
    setTimeout(() => {
      const blockEl = blockRefs.current[blockId];
      if (blockEl) {
        blockEl.focus();
      }
    }, 0);
  };

  if (!document) {
    return (
      <div className="flex-1 flex items-center justify-center">
        <div className="text-gray-500 animate-pulse">加载文档中...</div>
      </div>
    );
  }

  const blocks = document.getAllBlocks();

  return (
    <div className="flex-1 flex flex-col overflow-hidden">
      <div className="h-14 bg-gray-900/90 backdrop-blur-sm border-b border-gray-700 flex items-center px-6 gap-2">
        <span className="text-sm text-gray-400 mr-4">添加块:</span>
        <button
          onClick={() => handleAddBlock("heading")}
          className={cn(
            "flex items-center gap-2 px-3 py-1.5 rounded-md text-sm transition-all",
            "hover:bg-gray-800 text-gray-300 hover:text-white",
            "border border-gray-700 hover:border-teal-500/50"
          )}
        >
          <Heading1 className="w-4 h-4" />
          标题
        </button>
        <button
          onClick={() => handleAddBlock("paragraph")}
          className={cn(
            "flex items-center gap-2 px-3 py-1.5 rounded-md text-sm transition-all",
            "hover:bg-gray-800 text-gray-300 hover:text-white",
            "border border-gray-700 hover:border-teal-500/50"
          )}
        >
          <Type className="w-4 h-4" />
          段落
        </button>
        <button
          onClick={() => handleAddBlock("list")}
          className={cn(
            "flex items-center gap-2 px-3 py-1.5 rounded-md text-sm transition-all",
            "hover:bg-gray-800 text-gray-300 hover:text-white",
            "border border-gray-700 hover:border-teal-500/50"
          )}
        >
          <List className="w-4 h-4" />
          列表
        </button>

        <div className="ml-auto text-xs text-gray-500">
          <kbd className="bg-gray-800 px-1.5 py-0.5 rounded mr-1">Ctrl+H</kbd>
          标题
          <kbd className="bg-gray-800 px-1.5 py-0.5 rounded mx-1 ml-3">Ctrl+L</kbd>
          列表
        </div>
      </div>

      <div className="flex-1 overflow-y-auto">
        <div className="max-w-4xl mx-auto py-12 px-8">
          <div className="mb-8 text-center opacity-0 animate-fadeIn">
            <h1 className="text-4xl font-bold text-transparent bg-clip-text bg-gradient-to-r from-teal-400 to-emerald-400 mb-2">
              协作文档
            </h1>
            <p className="text-gray-500 text-sm">
              端到端加密 · 实时协作 · CRDT 同步
            </p>
          </div>

          <div className="space-y-1">
            {blocks.map((block) => (
              <EditorBlock
                key={block.blockId}
                ref={(el) => {
                  blockRefs.current[block.blockId] = el;
                }}
                block={block}
                content={blockContents[block.blockId] || ""}
                isActive={activeBlockId === block.blockId}
                onChange={(content) =>
                  handleBlockChange(block.blockId, content)
                }
                onFocus={() => handleBlockFocus(block.blockId)}
                onKeyDown={(e) => handleBlockKeyDown(e, block.blockId)}
              />
            ))}
          </div>

          <button
            onClick={() => handleAddBlock("paragraph")}
            className={cn(
              "w-full mt-4 py-4 rounded-lg border-2 border-dashed",
              "border-gray-700 hover:border-teal-500/50",
              "text-gray-500 hover:text-teal-400",
              "flex items-center justify-center gap-2",
              "transition-all duration-200"
            )}
          >
            <Plus className="w-5 h-5" />
            添加新块
          </button>
        </div>
      </div>
    </div>
  );
}
