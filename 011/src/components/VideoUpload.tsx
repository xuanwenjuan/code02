import React, { useCallback } from 'react';
import { Upload, Video } from 'lucide-react';
import { cn } from '@/lib/utils';

interface VideoUploadProps {
  onFileSelect: (file: File) => void;
  isLoading?: boolean;
}

export const VideoUpload: React.FC<VideoUploadProps> = ({
  onFileSelect,
  isLoading = false,
}) => {
  const handleDrop = useCallback(
    (e: React.DragEvent<HTMLDivElement>) => {
      e.preventDefault();
      const file = e.dataTransfer.files[0];
      if (file && file.type.startsWith('video/')) {
        onFileSelect(file);
      }
    },
    [onFileSelect]
  );

  const handleDragOver = useCallback((e: React.DragEvent<HTMLDivElement>) => {
    e.preventDefault();
  }, []);

  const handleFileChange = useCallback(
    (e: React.ChangeEvent<HTMLInputElement>) => {
      const file = e.target.files?.[0];
      if (file) {
        onFileSelect(file);
      }
    },
    [onFileSelect]
  );

  return (
    <div
      className={cn(
        'flex flex-col items-center justify-center w-full h-full min-h-[400px]',
        'border-2 border-dashed border-base-700 rounded-xl',
        'bg-base-900/50 backdrop-blur-sm',
        'transition-all duration-300 ease-out',
        'hover:border-accent-cyan/50 hover:bg-base-900/80',
        isLoading && 'opacity-50 pointer-events-none'
      )}
      onDrop={handleDrop}
      onDragOver={handleDragOver}
    >
      <input
        type="file"
        accept="video/*"
        onChange={handleFileChange}
        className="hidden"
        id="video-upload"
      />

      <div className="flex flex-col items-center gap-6 p-12">
        <div
          className={cn(
            'w-20 h-20 rounded-2xl',
            'bg-gradient-to-br from-accent-cyan/20 to-accent-orange/20',
            'flex items-center justify-center',
            'animate-pulse-slow'
          )}
        >
          <Video className="w-10 h-10 text-accent-cyan" />
        </div>

        <div className="flex flex-col items-center gap-2 text-center">
          <h3 className="text-xl font-semibold text-gray-100">
            上传视频文件
          </h3>
          <p className="text-sm text-gray-400 max-w-xs">
            拖拽视频文件到此处，或点击选择文件
            <br />
            支持 MP4, WebM, MOV 等格式
          </p>
        </div>

        <label
          htmlFor="video-upload"
          className={cn(
            'px-6 py-3 rounded-lg cursor-pointer',
            'bg-accent-cyan/10 border border-accent-cyan/30',
            'text-accent-cyan font-medium text-sm',
            'transition-all duration-200',
            'hover:bg-accent-cyan/20 hover:border-accent-cyan/50',
            'active:scale-95'
          )}
        >
          <div className="flex items-center gap-2">
            <Upload className="w-4 h-4" />
            <span>选择视频文件</span>
          </div>
        </label>
      </div>
    </div>
  );
};
