import React, { useCallback, useState } from 'react';
import { Upload, Music, FileAudio } from 'lucide-react';
import { useAudioStore } from '../store/audioStore';
import { useAudioFile } from '../hooks/useAudioFile';
import { detectFileFormat } from '../utils/audioDecoder';

export const AudioUploader: React.FC = () => {
  const [isDragging, setIsDragging] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const { file, isLoading, resetAudio } = useAudioStore();
  const { loadFile } = useAudioFile();

  const handleFile = useCallback(
    async (selectedFile: File) => {
      setError(null);
      const format = detectFileFormat(selectedFile.name);

      if (format === 'unknown') {
        setError('不支持的文件格式，请上传 MP3、AAC、M4A 或 WAV 文件');
        return;
      }

      try {
        await loadFile(selectedFile);
      } catch (e) {
        setError('文件加载失败，请重试');
      }
    },
    [loadFile]
  );

  const handleDragOver = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(true);
  }, []);

  const handleDragLeave = useCallback((e: React.DragEvent) => {
    e.preventDefault();
    setIsDragging(false);
  }, []);

  const handleDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      setIsDragging(false);

      const droppedFile = e.dataTransfer.files[0];
      if (droppedFile) {
        handleFile(droppedFile);
      }
    },
    [handleFile]
  );

  const handleInputChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const selectedFile = e.target.files?.[0];
      if (selectedFile) {
        handleFile(selectedFile);
      }
    },
    [handleFile]
  );

  const formatFileSize = (bytes: number): string => {
    if (bytes < 1024) return `${bytes} B`;
    if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
    return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
  };

  return (
    <div className="w-full">
      {!file ? (
        <div
          className={`relative border-2 border-dashed rounded-xl p-12 text-center transition-all duration-300 cursor-pointer
            ${isDragging
              ? 'border-blue-500 bg-blue-500/10'
              : 'border-slate-600 hover:border-slate-500 hover:bg-slate-800/50'
            }
          `}
          onDragOver={handleDragOver}
          onDragLeave={handleDragLeave}
          onDrop={handleDrop}
          onClick={() => document.getElementById('audio-input')?.click()}
        >
          <input
            id="audio-input"
            type="file"
            accept=".mp3,.aac,.m4a,.wav,.mp4"
            className="hidden"
            onChange={handleInputChange}
          />

          {isLoading ? (
            <div className="flex flex-col items-center gap-4">
              <div className="w-16 h-16 border-4 border-blue-500 border-t-transparent rounded-full animate-spin" />
              <p className="text-slate-300">正在解码音频文件...</p>
            </div>
          ) : (
            <>
              <div className="mb-4">
                <Upload
                  className={`w-16 h-16 mx-auto mb-4 transition-colors duration-300 ${
                    isDragging ? 'text-blue-400' : 'text-slate-500'
                  }`}
                />
                <Music className="w-12 h-12 mx-auto -mt-10 text-blue-500/30" />
              </div>
              <p className="text-lg font-medium text-slate-200 mb-2">
                拖拽音频文件到此处
              </p>
              <p className="text-sm text-slate-400 mb-4">或点击选择文件</p>
              <div className="flex items-center justify-center gap-2 text-xs text-slate-500">
                <FileAudio className="w-4 h-4" />
                <span>支持 MP3, AAC, M4A, WAV 格式</span>
              </div>
            </>
          )}
        </div>
      ) : (
        <div className="flex items-center justify-between p-4 bg-slate-800/50 rounded-xl border border-slate-700">
          <div className="flex items-center gap-4">
            <div className="w-12 h-12 bg-gradient-to-br from-blue-500 to-blue-600 rounded-lg flex items-center justify-center">
              <FileAudio className="w-6 h-6 text-white" />
            </div>
            <div>
              <p className="font-medium text-slate-200">{file.name}</p>
              <p className="text-sm text-slate-400">{formatFileSize(file.size)}</p>
            </div>
          </div>
          <button
            onClick={resetAudio}
            className="px-4 py-2 text-sm text-slate-400 hover:text-red-400 hover:bg-red-500/10 rounded-lg transition-colors"
          >
            移除
          </button>
        </div>
      )}

      {error && (
        <div className="mt-4 p-3 bg-red-500/10 border border-red-500/30 rounded-lg text-red-400 text-sm">
          {error}
        </div>
      )}
    </div>
  );
};
