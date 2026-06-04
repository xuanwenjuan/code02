import { Users, Shield, ShieldOff, Clock } from "lucide-react";
import { useRoomStore } from "@/store/room-store";
import { useEditorStore } from "@/store/editor-store";
import { cn } from "@/lib/utils";

export function OnlineUsersPanel() {
  const { onlineUsers, symmetricKey, userId } = useRoomStore();
  const { connectionState } = useEditorStore();

  const allUsers = [
    { userId, displayName: "You", color: "#0D9488", isLocal: true },
    ...onlineUsers.map((u) => ({ ...u, isLocal: false })),
  ];

  return (
    <div className="w-72 bg-gray-900/80 backdrop-blur-sm border-l border-gray-700 h-full flex flex-col">
      <div className="p-4 border-b border-gray-700">
        <div className="flex items-center gap-2 mb-3">
          <Users className="w-5 h-5 text-teal-400" />
          <h2 className="text-lg font-semibold text-white">协作者</h2>
          <span className="ml-auto bg-gray-700 text-gray-300 text-xs px-2 py-1 rounded-full">
            {allUsers.length}
          </span>
        </div>

        <div className="flex items-center gap-2 text-sm">
          {symmetricKey ? (
            <>
              <Shield className="w-4 h-4 text-emerald-400 animate-pulse" />
              <span className="text-emerald-400">端到端加密已启用</span>
            </>
          ) : (
            <>
              <ShieldOff className="w-4 h-4 text-amber-400" />
              <span className="text-amber-400">等待密钥交换...</span>
            </>
          )}
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {allUsers.map((user) => (
          <div
            key={user.userId}
            className={cn(
              "flex items-center gap-3 p-3 rounded-lg transition-all",
              user.isLocal
                ? "bg-teal-900/30 border border-teal-500/30"
                : "bg-gray-800/50 border border-gray-700/50"
            )}
          >
            <div
              className="w-8 h-8 rounded-full flex items-center justify-center text-white text-sm font-bold shadow-lg"
              style={{ backgroundColor: user.color }}
            >
              {user.displayName.charAt(0).toUpperCase()}
            </div>
            <div className="flex-1 min-w-0">
              <div className="text-sm font-medium text-white truncate">
                {user.displayName}
                {user.isLocal && (
                  <span className="text-xs text-teal-400 ml-2">(你)</span>
                )}
              </div>
              <div className="text-xs text-gray-400 flex items-center gap-1">
                <Clock className="w-3 h-3" />
                {connectionState}
              </div>
            </div>
            {symmetricKey && (
              <Shield className="w-4 h-4 text-emerald-400" />
            )}
          </div>
        ))}
      </div>

      <div className="p-4 border-t border-gray-700">
        <div className="text-xs text-gray-500 text-center">
          <p>服务器无法读取您的内容</p>
          <p className="text-emerald-500 mt-1">E2EE 端到端加密保护</p>
        </div>
      </div>
    </div>
  );
}
