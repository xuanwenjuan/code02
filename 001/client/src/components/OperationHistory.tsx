import { History, Clock, User } from "lucide-react";
import { useEditorStore } from "@/store/editor-store";
import { useRoomStore } from "@/store/room-store";

export function OperationHistory() {
  const { operationHistory } = useEditorStore();
  const { userId } = useRoomStore();

  const formatTime = (timestamp: number) => {
    const date = new Date(timestamp);
    return date.toLocaleTimeString("zh-CN", {
      hour: "2-digit",
      minute: "2-digit",
      second: "2-digit",
    });
  };

  const getTypeIcon = (type: string) => {
    switch (type) {
      case "insert":
        return <span className="text-emerald-400">+</span>;
      case "delete":
        return <span className="text-red-400">-</span>;
      case "add-block":
        return <span className="text-blue-400">▣</span>;
      case "remove-block":
        return <span className="text-amber-400">▢</span>;
      default:
        return <span className="text-gray-400">•</span>;
    }
  };

  const reversedHistory = [...operationHistory].reverse();

  return (
    <div className="w-80 bg-gray-900/80 backdrop-blur-sm border-r border-gray-700 h-full flex flex-col">
      <div className="p-4 border-b border-gray-700">
        <div className="flex items-center gap-2">
          <History className="w-5 h-5 text-teal-400" />
          <h2 className="text-lg font-semibold text-white">操作历史</h2>
        </div>
        <p className="text-xs text-gray-400 mt-1">
          显示最近 {operationHistory.length} 条操作
        </p>
      </div>

      <div className="flex-1 overflow-y-auto">
        {reversedHistory.length === 0 ? (
          <div className="flex flex-col items-center justify-center h-full text-gray-500 p-8">
            <Clock className="w-12 h-12 mb-3 opacity-50" />
            <p className="text-sm">暂无操作记录</p>
            <p className="text-xs mt-1">开始编辑后将显示历史</p>
          </div>
        ) : (
          <div className="relative">
            <div className="absolute left-7 top-0 bottom-0 w-px bg-gray-700" />

            <div className="p-3 space-y-2">
              {reversedHistory.map((op, idx) => (
                <div
                  key={`${op.timestamp}-${idx}`}
                  className="relative pl-10 pr-3 py-2 group"
                >
                  <div
                    className="absolute left-5 top-3 w-4 h-4 rounded-full border-2 border-gray-600 bg-gray-900 flex items-center justify-center text-xs"
                    style={{
                      borderColor:
                        op.userId === userId || op.userId === "me"
                          ? "#0D9488"
                          : "#6B7280",
                    }}
                  >
                    {getTypeIcon(op.type)}
                  </div>

                  <div
                    className={`text-sm p-2 rounded-lg ${
                      op.userId === userId || op.userId === "me"
                        ? "bg-teal-900/30"
                        : "bg-gray-800/50"
                    }`}
                  >
                    <div className="flex items-center gap-2 mb-1">
                      <User className="w-3 h-3 text-gray-400" />
                      <span className="text-xs text-gray-400">
                        {op.userId === userId || op.userId === "me"
                          ? "你"
                          : `用户 ${op.userId.slice(0, 6)}`}
                      </span>
                      <span className="text-xs text-gray-500 ml-auto">
                        {formatTime(op.timestamp)}
                      </span>
                    </div>
                    <p className="text-gray-300 text-sm break-all">
                      {op.detail}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
