import {
  Shield,
  ShieldOff,
  Wifi,
  WifiOff,
  Users,
  Key,
  CloudOff,
  RefreshCw,
  CheckCircle2,
} from "lucide-react";
import { useRoomStore } from "@/store/room-store";
import { useEditorStore } from "@/store/editor-store";
import { ConnectionState } from "@/types";
import { cn } from "@/lib/utils";

export function StatusBar() {
  const { symmetricKey, onlineUsers, roomId, isReconnecting } = useRoomStore();
  const { connectionState, documentVersion, syncState, isOfflineMode } =
    useEditorStore();

  const getConnectionIcon = () => {
    switch (connectionState) {
      case ConnectionState.CONNECTED:
        return <Wifi className="w-4 h-4 text-emerald-400" />;
      case ConnectionState.CONNECTING:
        return (
          <Wifi className="w-4 h-4 text-amber-400 animate-pulse" />
        );
      case ConnectionState.OFFLINE:
        return <CloudOff className="w-4 h-4 text-amber-400" />;
      case ConnectionState.SYNCING:
        return (
          <RefreshCw className="w-4 h-4 text-blue-400 animate-spin" />
        );
      case ConnectionState.DISCONNECTED:
      default:
        return <WifiOff className="w-4 h-4 text-red-400" />;
    }
  };

  const getConnectionText = () => {
    switch (connectionState) {
      case ConnectionState.CONNECTED:
        return "已连接";
      case ConnectionState.CONNECTING:
        return "连接中...";
      case ConnectionState.OFFLINE:
        return isOfflineMode ? "离线编辑中" : "连接中断";
      case ConnectionState.SYNCING:
        return "正在同步...";
      case ConnectionState.DISCONNECTED:
      default:
        return "未连接";
    }
  };

  const getConnectionColor = () => {
    switch (connectionState) {
      case ConnectionState.CONNECTED:
        return "text-emerald-400";
      case ConnectionState.CONNECTING:
        return "text-amber-400";
      case ConnectionState.OFFLINE:
        return "text-amber-400";
      case ConnectionState.SYNCING:
        return "text-blue-400";
      default:
        return "text-red-400";
    }
  };

  return (
    <div className="h-8 bg-gray-900 border-t border-gray-700 flex items-center px-4 text-xs text-gray-400 gap-6">
      <div className="flex items-center gap-2">
        {getConnectionIcon()}
        <span className={getConnectionColor()}>{getConnectionText()}</span>
        {isReconnecting && (
          <span className="text-amber-400 animate-pulse">
            (重连中...)
          </span>
        )}
      </div>

      {isOfflineMode && syncState.pendingCount > 0 && (
        <div className="flex items-center gap-2">
          <CloudOff className="w-4 h-4 text-amber-400" />
          <span className="text-amber-400">
            {syncState.pendingCount} 个操作待同步
          </span>
        </div>
      )}

      {connectionState === ConnectionState.SYNCING && (
        <div className="flex items-center gap-2">
          <RefreshCw className="w-4 h-4 text-blue-400 animate-spin" />
          <span className="text-blue-400">正在同步离线操作...</span>
        </div>
      )}

      {syncState.lastSyncTimestamp && !isOfflineMode && (
        <div className="flex items-center gap-1">
          <CheckCircle2 className="w-3 h-3 text-emerald-500" />
          <span className="text-gray-500">
            已同步 {syncState.syncedCount} 个操作
          </span>
        </div>
      )}

      <div className="flex items-center gap-2">
        {symmetricKey ? (
          <>
            <Shield className="w-4 h-4 text-emerald-400" />
            <span className="text-emerald-400">E2EE 加密</span>
          </>
        ) : (
          <>
            <ShieldOff className="w-4 h-4 text-amber-400" />
            <span className="text-amber-400">等待密钥</span>
          </>
        )}
      </div>

      <div className="flex items-center gap-2">
        <Key className="w-4 h-4 text-purple-400" />
        <span>
          {symmetricKey
            ? "密钥已交换"
            : onlineUsers.length > 0
              ? "正在交换密钥..."
              : "等待其他用户加入"}
        </span>
      </div>

      <div className="flex items-center gap-2">
        <Users className="w-4 h-4 text-blue-400" />
        <span>{onlineUsers.length + 1} 人在线</span>
      </div>

      <div className="ml-auto flex items-center gap-4">
        <span className="text-gray-500">版本 v{documentVersion}</span>
        {roomId && (
          <span className="text-gray-500 font-mono">
            房间: {roomId.slice(0, 12)}...
          </span>
        )}
      </div>
    </div>
  );
}
