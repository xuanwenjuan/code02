import React from 'react';
import {
  Video,
  FileVideo,
  Clock,
  Framer,
  Maximize2,
  Key,
} from 'lucide-react';
import { useVideoStore } from '@/store/videoStore';
import { formatSize, formatTime } from '@/utils/clipUtils';

export const VideoInfoPanel: React.FC = () => {
  const { project, isDecoding, decodeProgress } = useVideoStore();

  const {
    fileName,
    fileSize,
    codec,
    width,
    height,
    frameRate,
    duration,
    totalFrames,
    keyFrameIndices,
  } = project;

  if (!fileName && !isDecoding) {
    return null;
  }

  return (
    <div className="flex flex-col w-full bg-base-900 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-base-850 border-b border-base-700">
        <div className="flex items-center gap-2">
          <FileVideo className="w-4 h-4 text-accent-cyan" />
          <h3 className="font-medium text-gray-100">视频信息</h3>
        </div>
      </div>

      {isDecoding ? (
        <div className="p-4 space-y-3">
          <div className="flex items-center gap-2 text-sm text-gray-300">
            <Video className="w-4 h-4 text-accent-cyan animate-pulse" />
            <span>正在解码视频...</span>
          </div>
          <div className="space-y-1">
            <div className="flex justify-between text-xs">
              <span className="text-gray-400">解码进度</span>
              <span className="text-gray-300 font-mono">
                {Math.round(decodeProgress * 100)}%
              </span>
            </div>
            <div className="h-2 bg-base-800 rounded-full overflow-hidden">
              <div
                className="h-full bg-gradient-to-r from-accent-cyan to-accent-orange rounded-full transition-all duration-300"
                style={{ width: `${decodeProgress * 100}%` }}
              />
            </div>
          </div>
        </div>
      ) : (
        <div className="p-4 grid grid-cols-2 gap-3">
          <InfoItem icon={FileVideo} label="文件名" value={fileName} truncate />
          <InfoItem icon={FileVideo} label="文件大小" value={formatSize(fileSize)} />
          <InfoItem icon={Maximize2} label="分辨率" value={`${width} × ${height}`} />
          <InfoItem icon={Framer} label="帧率" value={`${frameRate.toFixed(1)} fps`} />
          <InfoItem icon={Clock} label="时长" value={formatTime(duration)} />
          <InfoItem icon={Video} label="总帧数" value={`${totalFrames} 帧`} />
          <InfoItem icon={Key} label="关键帧" value={`${keyFrameIndices.length} 帧`} />
          <InfoItem icon={FileVideo} label="编码格式" value={codec.toUpperCase()} />
        </div>
      )}
    </div>
  );
};

interface InfoItemProps {
  icon: React.ElementType;
  label: string;
  value: string;
  truncate?: boolean;
}

const InfoItem: React.FC<InfoItemProps> = ({ icon: Icon, label, value, truncate }) => (
  <div className="flex items-start gap-2">
    <Icon className="w-4 h-4 text-gray-500 mt-0.5 flex-shrink-0" />
    <div className="min-w-0">
      <div className="text-xs text-gray-500">{label}</div>
      <div
        className={`text-sm text-gray-200 font-mono ${
          truncate ? 'truncate' : ''
        }`}
        title={truncate ? value : undefined}
      >
        {value || '-'}
      </div>
    </div>
  </div>
);
