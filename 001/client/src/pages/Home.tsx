import { useState, useEffect } from "react";
import { useNavigate } from "react-router-dom";
import {
  Plus,
  LogIn,
  Copy,
  Check,
  History,
  Shield,
  Zap,
  Users,
  ArrowRight,
} from "lucide-react";
import { useRoomStore } from "@/store/room-store";
import { cn } from "@/lib/utils";

export default function Home() {
  const navigate = useNavigate();
  const { initUser, createRoom, joinRoom, recentRooms, isJoining, connectionError, userId } =
    useRoomStore();

  const [roomIdInput, setRoomIdInput] = useState("");
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [isCreating, setIsCreating] = useState(false);
  const [showJoinForm, setShowJoinForm] = useState(false);

  useEffect(() => {
    initUser();
  }, [initUser]);

  const handleCreateRoom = async () => {
    try {
      setIsCreating(true);
      const roomId = await createRoom();
      navigate(`/editor/${roomId}`);
    } catch (error) {
      console.error("Failed to create room:", error);
    } finally {
      setIsCreating(false);
    }
  };

  const handleJoinRoom = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!roomIdInput.trim()) return;

    try {
      await joinRoom(roomIdInput.trim());
      navigate(`/editor/${roomIdInput.trim()}`);
    } catch (error) {
      console.error("Failed to join room:", error);
    }
  };

  const handleQuickJoin = async (roomId: string) => {
    try {
      await joinRoom(roomId);
      navigate(`/editor/${roomId}`);
    } catch (error) {
      console.error("Failed to join room:", error);
    }
  };

  const copyToClipboard = (text: string, id: string) => {
    navigator.clipboard.writeText(text);
    setCopiedId(id);
    setTimeout(() => setCopiedId(null), 2000);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-gray-950 via-gray-900 to-gray-950 text-white overflow-hidden">
      <div className="absolute inset-0 overflow-hidden pointer-events-none">
        <div className="absolute top-1/4 left-1/4 w-96 h-96 bg-teal-500/10 rounded-full blur-3xl animate-pulse" />
        <div
          className="absolute bottom-1/4 right-1/4 w-96 h-96 bg-emerald-500/10 rounded-full blur-3xl animate-pulse"
          style={{ animationDelay: "1s" }}
        />
        <div className="absolute inset-0 bg-[linear-gradient(rgba(13,148,136,0.03)_1px,transparent_1px),linear-gradient(90deg,rgba(13,148,136,0.03)_1px,transparent_1px)] bg-[size:50px_50px]" />
      </div>

      <div className="relative z-10 min-h-screen flex flex-col">
        <header className="border-b border-gray-800/50 backdrop-blur-sm bg-gray-950/50">
          <div className="max-w-7xl mx-auto px-6 py-4 flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 rounded-xl bg-gradient-to-br from-teal-500 to-emerald-600 flex items-center justify-center shadow-lg shadow-teal-500/20">
                <Shield className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold bg-gradient-to-r from-teal-400 to-emerald-400 bg-clip-text text-transparent">
                  E2EE 协作编辑器
                </h1>
                <p className="text-xs text-gray-500">端到端加密实时协作</p>
              </div>
            </div>
            <div className="flex items-center gap-3">
              <div className="flex items-center gap-2 px-3 py-1.5 bg-gray-800/50 rounded-lg border border-gray-700/50">
                <Users className="w-4 h-4 text-teal-400" />
                <span className="text-sm text-gray-400">
                  {userId ? `ID: ${userId.slice(0, 8)}` : "初始化中..."}
                </span>
              </div>
            </div>
          </div>
        </header>

        <main className="flex-1 flex items-center justify-center p-8">
          <div className="w-full max-w-2xl">
            <div className="text-center mb-12 animate-fadeIn">
              <h2 className="text-5xl font-bold mb-4">
                <span className="bg-gradient-to-r from-teal-400 via-emerald-400 to-cyan-400 bg-clip-text text-transparent">
                  安全协作
                </span>
                <br />
                <span className="text-white">从这里开始</span>
              </h2>
              <p className="text-gray-400 text-lg max-w-lg mx-auto">
                使用 WebRTC 点对点传输 + CRDT 冲突-free 同步 +
                端到端加密，服务器无法读取您的任何内容
              </p>
            </div>

            <div className="grid md:grid-cols-2 gap-6 mb-10">
              <div className="relative group">
                <div className="absolute inset-0 bg-gradient-to-br from-teal-500/20 to-emerald-500/20 rounded-2xl blur-xl group-hover:blur-2xl transition-all duration-500" />
                <div className="relative bg-gray-900/80 backdrop-blur-sm border border-gray-800 rounded-2xl p-6 hover:border-teal-500/50 transition-all duration-300">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-teal-500 to-emerald-600 flex items-center justify-center mb-5 shadow-lg shadow-teal-500/30">
                    <Plus className="w-7 h-7 text-white" />
                  </div>
                  <h3 className="text-xl font-semibold mb-2">创建新房间</h3>
                  <p className="text-gray-400 text-sm mb-5">
                    创建一个新的协作文档房间，邀请他人加入
                  </p>
                  <button
                    onClick={handleCreateRoom}
                    disabled={isCreating}
                    className={cn(
                      "w-full py-3 px-4 rounded-xl font-medium",
                      "bg-gradient-to-r from-teal-500 to-emerald-600",
                      "hover:from-teal-400 hover:to-emerald-500",
                      "text-white shadow-lg shadow-teal-500/25",
                      "hover:shadow-teal-500/40",
                      "transition-all duration-300 transform hover:-translate-y-0.5",
                      "disabled:opacity-50 disabled:cursor-not-allowed",
                      "flex items-center justify-center gap-2"
                    )}
                  >
                    {isCreating ? (
                      <>
                        <div className="w-5 h-5 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                        创建中...
                      </>
                    ) : (
                      <>
                        创建房间 <ArrowRight className="w-4 h-4" />
                      </>
                    )}
                  </button>
                </div>
              </div>

              <div className="relative group">
                <div className="absolute inset-0 bg-gradient-to-br from-blue-500/20 to-cyan-500/20 rounded-2xl blur-xl group-hover:blur-2xl transition-all duration-500" />
                <div className="relative bg-gray-900/80 backdrop-blur-sm border border-gray-800 rounded-2xl p-6 hover:border-blue-500/50 transition-all duration-300">
                  <div className="w-14 h-14 rounded-2xl bg-gradient-to-br from-blue-500 to-cyan-600 flex items-center justify-center mb-5 shadow-lg shadow-blue-500/30">
                    <LogIn className="w-7 h-7 text-white" />
                  </div>
                  <h3 className="text-xl font-semibold mb-2">加入已有房间</h3>
                  <p className="text-gray-400 text-sm mb-5">
                    输入房间 ID，加入协作编辑会话
                  </p>

                  {!showJoinForm ? (
                    <button
                      onClick={() => setShowJoinForm(true)}
                      className={cn(
                        "w-full py-3 px-4 rounded-xl font-medium",
                        "bg-gray-800 hover:bg-gray-700",
                        "text-white border border-gray-700",
                        "transition-all duration-300 transform hover:-translate-y-0.5",
                        "flex items-center justify-center gap-2"
                      )}
                    >
                      输入房间 ID <ArrowRight className="w-4 h-4" />
                    </button>
                  ) : (
                    <form onSubmit={handleJoinRoom} className="space-y-3">
                      <input
                        type="text"
                        value={roomIdInput}
                        onChange={(e) => setRoomIdInput(e.target.value)}
                        placeholder="输入房间 ID..."
                        className={cn(
                          "w-full px-4 py-3 rounded-xl",
                          "bg-gray-800 border border-gray-700",
                          "focus:border-blue-500 focus:ring-2 focus:ring-blue-500/20",
                          "outline-none text-white placeholder-gray-500",
                          "transition-all"
                        )}
                        autoFocus
                      />
                      {connectionError && (
                        <p className="text-red-400 text-xs">{connectionError}</p>
                      )}
                      <div className="flex gap-2">
                        <button
                          type="button"
                          onClick={() => setShowJoinForm(false)}
                          className={cn(
                            "flex-1 py-2.5 px-4 rounded-lg",
                            "bg-gray-800 hover:bg-gray-700",
                            "text-gray-400 hover:text-white",
                            "transition-all"
                          )}
                        >
                          取消
                        </button>
                        <button
                          type="submit"
                          disabled={isJoining || !roomIdInput.trim()}
                          className={cn(
                            "flex-1 py-2.5 px-4 rounded-lg font-medium",
                            "bg-gradient-to-r from-blue-500 to-cyan-600",
                            "hover:from-blue-400 hover:to-cyan-500",
                            "text-white shadow-lg shadow-blue-500/25",
                            "transition-all",
                            "disabled:opacity-50 disabled:cursor-not-allowed",
                            "flex items-center justify-center gap-2"
                          )}
                        >
                          {isJoining ? (
                            <div className="w-4 h-4 border-2 border-white/30 border-t-white rounded-full animate-spin" />
                          ) : (
                            "加入"
                          )}
                        </button>
                      </div>
                    </form>
                  )}
                </div>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-4 mb-10">
              {[
                {
                  icon: <Shield className="w-5 h-5 text-teal-400" />,
                  title: "端到端加密",
                  desc: "公钥加密对称密钥",
                },
                {
                  icon: <Zap className="w-5 h-5 text-amber-400" />,
                  title: "实时同步",
                  desc: "WebRTC DataChannel",
                },
                {
                  icon: <Users className="w-5 h-5 text-blue-400" />,
                  title: "多人协作",
                  desc: "CRDT 无冲突合并",
                },
              ].map((feature, idx) => (
                <div
                  key={idx}
                  className="bg-gray-900/50 border border-gray-800 rounded-xl p-4 text-center hover:border-gray-700 transition-all"
                >
                  <div className="flex justify-center mb-3">{feature.icon}</div>
                  <h4 className="text-sm font-medium text-white mb-1">
                    {feature.title}
                  </h4>
                  <p className="text-xs text-gray-500">{feature.desc}</p>
                </div>
              ))}
            </div>

            {recentRooms.length > 0 && (
              <div className="bg-gray-900/50 border border-gray-800 rounded-2xl p-6">
                <div className="flex items-center gap-2 mb-4">
                  <History className="w-5 h-5 text-gray-400" />
                  <h3 className="text-lg font-medium text-white">最近房间</h3>
                </div>
                <div className="space-y-2">
                  {recentRooms.slice(0, 5).map((roomId) => (
                    <div
                      key={roomId}
                      className="group flex items-center justify-between p-3 rounded-lg bg-gray-800/50 hover:bg-gray-800 transition-all"
                    >
                      <div className="flex items-center gap-3">
                        <div className="w-8 h-8 rounded-lg bg-teal-500/20 flex items-center justify-center">
                          <Shield className="w-4 h-4 text-teal-400" />
                        </div>
                        <span className="font-mono text-sm text-gray-300">
                          {roomId}
                        </span>
                      </div>
                      <div className="flex items-center gap-1 opacity-0 group-hover:opacity-100 transition-opacity">
                        <button
                          onClick={() => copyToClipboard(roomId, roomId)}
                          className="p-1.5 rounded-md hover:bg-gray-700 text-gray-400 hover:text-white transition-all"
                          title="复制房间 ID"
                        >
                          {copiedId === roomId ? (
                            <Check className="w-4 h-4 text-emerald-400" />
                          ) : (
                            <Copy className="w-4 h-4" />
                          )}
                        </button>
                        <button
                          onClick={() => handleQuickJoin(roomId)}
                          className={cn(
                            "px-3 py-1.5 rounded-md text-xs font-medium",
                            "bg-teal-500/20 text-teal-400",
                            "hover:bg-teal-500/30",
                            "transition-all"
                          )}
                        >
                          加入
                        </button>
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </main>

        <footer className="border-t border-gray-800/50 py-4 text-center">
          <p className="text-xs text-gray-500">
            数据全程加密 · 服务器零知识 · 开源透明
          </p>
        </footer>
      </div>

      <style>{`
        @keyframes fadeIn {
          from { opacity: 0; transform: translateY(10px); }
          to { opacity: 1; transform: translateY(0); }
        }
        .animate-fadeIn {
          animation: fadeIn 0.6s ease-out forwards;
        }
      `}</style>
    </div>
  );
}
