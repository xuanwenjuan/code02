import { useState } from 'react';
import { Waves, Github, Info, Music, Mic } from 'lucide-react';
import { AudioUploader } from '@/components/AudioUploader';
import { WaveformCanvas } from '@/components/WaveformCanvas';
import { PlaybackControls } from '@/components/PlaybackControls';
import { ParameterControls } from '@/components/ParameterControls';
import { MicrophoneControls } from '@/components/MicrophoneControls';
import { useAudioStore } from '@/store/audioStore';
import { useMicrophone } from '@/hooks/useMicrophone';

export default function Home() {
  const { inputMode, audioBuffer, setInputMode, resetAudio } = useAudioStore();
  const { stopMicrophone } = useMicrophone();
  const [showInfo, setShowInfo] = useState(false);

  const handleModeChange = (mode: 'file' | 'mic') => {
    if (mode === 'file') {
      stopMicrophone();
    } else {
      resetAudio();
    }
    setInputMode(mode);
  };

  return (
    <div className="min-h-screen bg-gradient-to-br from-slate-900 via-slate-800 to-slate-900">
      <div className="absolute inset-0 bg-[radial-gradient(ellipse_at_top,_var(--tw-gradient-stops))] from-blue-900/20 via-transparent to-transparent pointer-events-none" />

      <header className="relative z-10 border-b border-slate-700/50 backdrop-blur-sm bg-slate-900/30">
        <div className="max-w-6xl mx-auto px-6 py-4">
          <div className="flex items-center justify-between">
            <div className="flex items-center gap-3">
              <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-blue-600 rounded-xl flex items-center justify-center shadow-lg shadow-blue-500/20">
                <Waves className="w-5 h-5 text-white" />
              </div>
              <div>
                <h1 className="text-xl font-bold text-white">
                  音频变调变速处理器
                </h1>
                <p className="text-xs text-slate-400">
                  WebCodecs + AudioWorklet + Phase Vocoder
                </p>
              </div>
            </div>
            <div className="flex items-center gap-2">
              <button
                onClick={() => setShowInfo(!showInfo)}
                className={`p-2 rounded-lg transition-colors ${
                  showInfo
                    ? 'bg-blue-500/20 text-blue-400'
                    : 'text-slate-400 hover:text-white hover:bg-slate-700/50'
                }`}
                title="关于"
              >
                <Info className="w-5 h-5" />
              </button>
              <a
                href="https://github.com"
                target="_blank"
                rel="noopener noreferrer"
                className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-700/50 transition-colors"
                title="GitHub"
              >
                <Github className="w-5 h-5" />
              </a>
            </div>
          </div>
        </div>
      </header>

      <main className="relative z-10 max-w-6xl mx-auto px-6 py-8">
        {showInfo && (
          <div className="mb-8 p-6 bg-blue-500/10 border border-blue-500/30 rounded-2xl">
            <h3 className="text-lg font-semibold text-blue-300 mb-3">关于本项目</h3>
            <div className="space-y-2 text-sm text-slate-300">
              <p>
                这是一个基于 Web 原生技术的实时音频处理器，使用
                <span className="font-mono text-blue-400"> AudioWorklet </span>
                在独立线程中运行相位声码器算法，实现低延迟、高质量的变调变速处理。
              </p>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4 mt-4">
                <div className="p-3 bg-slate-800/50 rounded-lg">
                  <p className="font-medium text-slate-200 mb-1">技术栈</p>
                  <ul className="text-xs text-slate-400 space-y-1">
                    <li>• React 18 + TypeScript + Vite</li>
                    <li>• Web Audio API + AudioWorklet</li>
                    <li>• STFT 相位声码器算法</li>
                    <li>• Canvas 2D 波形可视化</li>
                  </ul>
                </div>
                <div className="p-3 bg-slate-800/50 rounded-lg">
                  <p className="font-medium text-slate-200 mb-1">功能特性</p>
                  <ul className="text-xs text-slate-400 space-y-1">
                    <li>• 变调不变速 (±12 半音)</li>
                    <li>• 变速不变调 (0.5x ~ 2x)</li>
                    <li>• AB 循环播放</li>
                    <li>• 实时麦克风变调处理</li>
                  </ul>
                </div>
              </div>
            </div>
          </div>
        )}

        <div className="flex gap-2 mb-8">
          <button
            onClick={() => handleModeChange('file')}
            className={`flex-1 flex items-center justify-center gap-2 py-3 px-6 rounded-xl font-medium transition-all duration-300 ${
              inputMode === 'file'
                ? 'bg-gradient-to-r from-blue-500 to-blue-600 text-white shadow-lg shadow-blue-500/30'
                : 'bg-slate-800/50 text-slate-400 hover:bg-slate-700/50 hover:text-slate-300 border border-slate-700'
            }`}
          >
            <Music className="w-5 h-5" />
            音频文件模式
          </button>
          <button
            onClick={() => handleModeChange('mic')}
            className={`flex-1 flex items-center justify-center gap-2 py-3 px-6 rounded-xl font-medium transition-all duration-300 ${
              inputMode === 'mic'
                ? 'bg-gradient-to-r from-green-500 to-green-600 text-white shadow-lg shadow-green-500/30'
                : 'bg-slate-800/50 text-slate-400 hover:bg-slate-700/50 hover:text-slate-300 border border-slate-700'
            }`}
          >
            <Mic className="w-5 h-5" />
            麦克风模式
          </button>
        </div>

        <div className="space-y-8">
          {inputMode === 'file' ? (
            <>
              <section>
                <AudioUploader />
              </section>

              {audioBuffer && (
                <>
                  <section className="bg-slate-800/30 backdrop-blur-sm rounded-2xl p-6 border border-slate-700/50">
                    <h2 className="text-lg font-semibold text-slate-200 mb-4 flex items-center gap-2">
                      <span className="w-2 h-2 bg-blue-500 rounded-full animate-pulse" />
                      波形预览
                    </h2>
                    <div className="flex justify-center">
                      <WaveformCanvas width={900} height={220} />
                    </div>
                  </section>

                  <section>
                    <PlaybackControls />
                  </section>

                  <section>
                    <h2 className="text-lg font-semibold text-slate-200 mb-4 flex items-center gap-2">
                      <span className="w-2 h-2 bg-green-500 rounded-full" />
                      实时处理参数
                    </h2>
                    <ParameterControls />
                  </section>

                  <section className="bg-slate-800/30 backdrop-blur-sm rounded-2xl p-6 border border-slate-700/50">
                    <h3 className="text-sm font-semibold text-slate-300 mb-3">使用提示</h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-4 gap-4 text-sm text-slate-400">
                      <div className="flex items-start gap-3">
                        <span className="w-6 h-6 bg-blue-500/20 text-blue-400 rounded-lg flex items-center justify-center flex-shrink-0 text-xs font-bold">1</span>
                        <p>点击波形任意位置可跳转播放</p>
                      </div>
                      <div className="flex items-start gap-3">
                        <span className="w-6 h-6 bg-amber-500/20 text-amber-400 rounded-lg flex items-center justify-center flex-shrink-0 text-xs font-bold">2</span>
                        <p>Shift+点击波形设置循环A点</p>
                      </div>
                      <div className="flex items-start gap-3">
                        <span className="w-6 h-6 bg-red-500/20 text-red-400 rounded-lg flex items-center justify-center flex-shrink-0 text-xs font-bold">3</span>
                        <p>Shift+Alt+点击设置循环B点</p>
                      </div>
                      <div className="flex items-start gap-3">
                        <span className="w-6 h-6 bg-green-500/20 text-green-400 rounded-lg flex items-center justify-center flex-shrink-0 text-xs font-bold">4</span>
                        <p>点击循环按钮启用AB循环播放</p>
                      </div>
                    </div>
                  </section>
                </>
              )}

              {!audioBuffer && (
                <section className="text-center py-16">
                  <div className="w-24 h-24 mx-auto mb-6 bg-slate-800/50 rounded-full flex items-center justify-center">
                    <Waves className="w-12 h-12 text-slate-600" />
                  </div>
                  <h2 className="text-xl font-semibold text-slate-300 mb-2">
                    上传音频文件开始处理
                  </h2>
                  <p className="text-slate-500 max-w-md mx-auto">
                    支持 MP3、AAC、M4A、WAV 格式，使用相位声码器算法实现高质量的实时变调变速处理
                  </p>
                </section>
              )}
            </>
          ) : (
            <>
              <section>
                <MicrophoneControls />
              </section>

              <section className="bg-slate-800/30 backdrop-blur-sm rounded-2xl p-6 border border-slate-700/50">
                <h3 className="text-sm font-semibold text-slate-300 mb-3">麦克风使用提示</h3>
                <div className="grid grid-cols-1 md:grid-cols-2 gap-4 text-sm text-slate-400">
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 bg-green-500/20 text-green-400 rounded-lg flex items-center justify-center flex-shrink-0 text-xs font-bold">1</span>
                    <p>建议使用耳机监听，避免产生啸叫和回声</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 bg-blue-500/20 text-blue-400 rounded-lg flex items-center justify-center flex-shrink-0 text-xs font-bold">2</span>
                    <p>开启回声消除可有效减少麦克风拾取到的扬声器声音</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 bg-amber-500/20 text-amber-400 rounded-lg flex items-center justify-center flex-shrink-0 text-xs font-bold">3</span>
                    <p>调节麦克风音量使输入电平保持在绿色区域最佳</p>
                  </div>
                  <div className="flex items-start gap-3">
                    <span className="w-6 h-6 bg-purple-500/20 text-purple-400 rounded-lg flex items-center justify-center flex-shrink-0 text-xs font-bold">4</span>
                    <p>低延迟处理可用于实时语音变声和K歌练习</p>
                  </div>
                </div>
              </section>

              <section className="bg-gradient-to-r from-blue-500/10 to-purple-500/10 border border-blue-500/20 rounded-2xl p-6">
                <h3 className="text-sm font-semibold text-slate-200 mb-3">算法特性</h3>
                <div className="grid grid-cols-1 md:grid-cols-3 gap-4 text-xs text-slate-400">
                  <div className="p-3 bg-slate-800/30 rounded-lg">
                    <p className="font-medium text-slate-300 mb-1">低延迟架构</p>
                    <p>FFT Size: 1024, Hop Size: 128</p>
                    <p>理论延迟: ~21ms @48kHz</p>
                  </div>
                  <div className="p-3 bg-slate-800/30 rounded-lg">
                    <p className="font-medium text-slate-300 mb-1">相位声码器</p>
                    <p>STFT + IFFT 变换</p>
                    <p>87.5% 重叠率, 8x 重叠相加</p>
                  </div>
                  <div className="p-3 bg-slate-800/30 rounded-lg">
                    <p className="font-medium text-slate-300 mb-1">质量优化</p>
                    <p>4点高斯频谱平滑</p>
                    <p>静音检测 + 渐入渐出</p>
                  </div>
                </div>
              </section>
            </>
          )}
        </div>
      </main>

      <footer className="relative z-10 border-t border-slate-700/50 mt-16">
        <div className="max-w-6xl mx-auto px-6 py-6">
          <div className="flex flex-col md:flex-row items-center justify-between gap-4">
            <p className="text-sm text-slate-500">
              基于 Web Audio API 和 AudioWorklet 构建 · 使用相位声码器算法
            </p>
            <div className="flex items-center gap-4">
              <span className="text-xs text-slate-600">音调: ±12 半音</span>
              <span className="text-slate-700">•</span>
              <span className="text-xs text-slate-600">速度: 0.5x ~ 2x</span>
              <span className="text-slate-700">•</span>
              <span className="text-xs text-slate-600">延迟: ~21ms</span>
            </div>
          </div>
        </div>
      </footer>
    </div>
  );
}
