import { useEffect } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { ArrowLeft, Copy, Check, Share2 } from "lucide-react";
import { DocumentEditor } from "@/components/DocumentEditor";
import { OnlineUsersPanel } from "@/components/OnlineUsersPanel";
import { OperationHistory } from "@/components/OperationHistory";
import { StatusBar } from "@/components/StatusBar";
import { useRoomStore } from "@/store/room-store";
import { useEditorStore } from "@/store/editor-store";
import { useState } from "react";
import { cn } from "@/lib/utils";

export default function Editor() {
  const { roomId } = useParams<{ roomId: string }>();
  const navigate = useNavigate();
  const {
    userId,
    roomId: currentRoomId,
    symmetricKey,
    leaveRoom,
    peerManager,
    initUser,
  } = useRoomStore();

  const { initDocument, e2eeEnabled } = useEditorStore();
  const [copied, setCopied] = useState(false);
  const [showHistory, setShowHistory] = useState(true);
  const [showUsers, setShowUsers] = useState(true);

  useEffect(() => {
    initUser();
  }, [initUser]);

  useEffect(() => {
    if (userId && !currentRoomId && roomId) {
      const autoJoin = async () => {
        try {
          const joinRoom = useRoomStore.getState().joinRoom;
          await joinRoom(roomId);
        } catch (e) {
          console.error("Auto-join failed:", e);
        }
      };
      autoJoin();
    }
  }, [userId, currentRoomId, roomId]);

  useEffect(() => {
    if (userId) {
      initDocument(userId, roomId);
    }
  }, [userId, initDocument, roomId]);

  useEffect(() => {
    if (peerManager) {
      const generateSymmetricKeyFn = async () => {
        if (!symmetricKey) {
          const { generateSymmetricKey } = await import("@/crypto/e2ee");
          const key = await generateSymmetricKey();
          useRoomStore.getState().setSymmetricKey(key);
        }
      };
      generateSymmetricKeyFn();
    }
  }, [peerManager, symmetricKey]);

  useEffect(() => {
    return () => {
    };
  }, []);

  const handleLeave = () => {
    leaveRoom();
    navigate("/");
  };

  const copyRoomId = () => {
    if (roomId) {
      navigator.clipboard.writeText(roomId);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    }
  };

  return (
    <div className="h-screen flex flex-col bg-gray-950 text-white overflow-hidden">
      <header className="h-14 bg-gray-900/90 backdrop-blur-sm border-b border-gray-800 flex items-center px-4 gap-4 shrink-0">
        <button
          onClick={handleLeave}
          className={cn(
            "flex items-center gap-2 px-3 py-1.5 rounded-lg",
            "text-gray-400 hover:text-white hover:bg-gray-800",
            "transition-all text-sm"
          )}
        >
          <ArrowLeft className="w-4 h-4" />
          返回
        </button>

        <div className="w-px h-6 bg-gray-800" />

        <div className="flex items-center gap-2">
          <h1 className="font-semibold text-white">协作文档</h1>
          {symmetricKey && (
            <span className="px-2 py-0.5 bg-emerald-500/20 text-emerald-400 text-xs rounded-full border border-emerald-500/30">
              端到端加密
            </span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <button
            onClick={copyRoomId}
            className={cn(
              "flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm",
              "bg-gray-800 hover:bg-gray-700",
              "text-gray-300 hover:text-white",
              "transition-all"
            )}
          >
            {copied ? (
              <Check className="w-4 h-4 text-emerald-400" />
            ) : (
              <Copy className="w-4 h-4" />
            )}
            <span className="font-mono text-xs">{roomId?.slice(0, 12)}...</span>
          </button>

          <button
            className={cn(
              "flex items-center gap-2 px-3 py-1.5 rounded-lg text-sm",
              "bg-teal-500/20 hover:bg-teal-500/30",
              "text-teal-400",
              "transition-all"
            )}
          >
            <Share2 className="w-4 h-4" />
            分享
          </button>
        </div>

        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => setShowHistory(!showHistory)}
            className={cn(
              "p-2 rounded-lg transition-all",
              showHistory
                ? "bg-teal-500/20 text-teal-400"
                : "hover:bg-gray-800 text-gray-400"
            )}
            title="操作历史"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="w-5 h-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 8v4l3 3m6-3a9 9 0 11-18 0 9 9 0 0118 0z"
              />
            </svg>
          </button>
          <button
            onClick={() => setShowUsers(!showUsers)}
            className={cn(
              "p-2 rounded-lg transition-all",
              showUsers
                ? "bg-teal-500/20 text-teal-400"
                : "hover:bg-gray-800 text-gray-400"
            )}
            title="在线用户"
          >
            <svg
              xmlns="http://www.w3.org/2000/svg"
              className="w-5 h-5"
              fill="none"
              viewBox="0 0 24 24"
              stroke="currentColor"
            >
              <path
                strokeLinecap="round"
                strokeLinejoin="round"
                strokeWidth={2}
                d="M12 4.354a4 4 0 110 5.292M15 21H3v-1a6 6 0 0112 0v1zm0 0h6v-1a6 6 0 00-9-5.197M13 7a4 4 0 11-8 0 4 4 0 018 0z"
              />
            </svg>
          </button>
        </div>
      </header>

      <div className="flex-1 flex overflow-hidden">
        {showHistory && <OperationHistory />}

        <main className="flex-1 flex flex-col overflow-hidden bg-gradient-to-b from-gray-950 to-gray-900">
          <DocumentEditor />
        </main>

        {showUsers && <OnlineUsersPanel />}
      </div>

      <StatusBar />

      <style>{`
        @keyframes pulse {
          0%, 100% { opacity: 1; }
          50% { opacity: 0.5; }
        }
      `}</style>
    </div>
  );
}
