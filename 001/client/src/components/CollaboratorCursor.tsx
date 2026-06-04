import { cn } from "@/lib/utils";
import type { CollaboratorState } from "@/types";

interface CollaboratorCursorProps {
  collaborator: CollaboratorState;
  charWidth: number;
  lineHeight: number;
  paddingX: number;
  paddingY: number;
}

export function CollaboratorCursor({
  collaborator,
  charWidth,
  lineHeight,
  paddingX,
  paddingY,
}: CollaboratorCursorProps) {
  const left = paddingX + collaborator.position * charWidth;
  const top = paddingY;

  return (
    <div
      className="absolute pointer-events-none transition-all duration-100 ease-out z-10"
      style={{
        left: `${left}px`,
        top: `${top}px`,
      }}
    >
      <div
        className="w-0.5 h-full"
        style={{
          backgroundColor: collaborator.color,
          height: `${lineHeight}px`,
          animation: "pulse 1.5s ease-in-out infinite",
        }}
      />
      <div
        className="absolute -top-5 left-0 px-2 py-0.5 rounded text-xs text-white whitespace-nowrap font-medium shadow-lg"
        style={{
          backgroundColor: collaborator.color,
        }}
      >
        {collaborator.displayName}
      </div>
      {collaborator.selectionLength > 0 && (
        <div
          className="absolute top-0 opacity-30 pointer-events-none"
          style={{
            left: 0,
            width: `${collaborator.selectionLength * charWidth}px`,
            height: `${lineHeight}px`,
            backgroundColor: collaborator.color,
          }}
        />
      )}
    </div>
  );
}
