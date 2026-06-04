import React from 'react';
import { Users, Circle, Clock } from 'lucide-react';
import { useVideoStore } from '@/store/videoStore';
import { cn } from '@/lib/utils';
import { frameToTime, formatTime } from '@/utils/clipUtils';
import type { User } from '../../shared/types';

const AVATAR_COLORS = [
  '#00E5CC',
  '#FF6B35',
  '#FFB800',
  '#8B5CF6',
  '#EC4899',
  '#10B981',
  '#3B82F6',
  '#F97316',
];

function getAvatarColor(userId: string): string {
  let hash = 0;
  for (let i = 0; i < userId.length; i++) {
    hash = userId.charCodeAt(i) + ((hash << 5) - hash);
  }
  return AVATAR_COLORS[Math.abs(hash) % AVATAR_COLORS.length];
}

function getInitials(name: string): string {
  return name
    .split(/\s+/)
    .map((n) => n[0])
    .join('')
    .toUpperCase()
    .slice(0, 2);
}

interface UserAvatarProps {
  user: User;
  size?: 'sm' | 'md' | 'lg';
  showStatus?: boolean;
}

const UserAvatar: React.FC<UserAvatarProps> = ({ user, size = 'md', showStatus = true }) => {
  const sizeClasses = {
    sm: 'w-6 h-6 text-xs',
    md: 'w-8 h-8 text-sm',
    lg: 'w-10 h-10 text-base',
  };

  const color = user.color || getAvatarColor(user.id);

  return (
    <div className="relative flex-shrink-0">
      <div
        className={cn(
          'rounded-full flex items-center justify-center font-medium text-white',
          sizeClasses[size]
        )}
        style={{ backgroundColor: color }}
      >
        {user.avatar ? (
          <img
            src={user.avatar}
            alt={user.name}
            className="w-full h-full rounded-full object-cover"
          />
        ) : (
          getInitials(user.name)
        )}
      </div>
      {showStatus && (
        <div className="absolute -bottom-0.5 -right-0.5 w-2.5 h-2.5 bg-green-500 rounded-full border-2 border-base-900" />
      )}
    </div>
  );
};

interface UserListItemProps {
  user: User;
  isCurrentUser: boolean;
  cursorInfo?: { frameIndex: number; timestamp: number };
  frameRate: number;
}

const UserListItem: React.FC<UserListItemProps> = ({
  user,
  isCurrentUser,
  cursorInfo,
  frameRate,
}) => {
  return (
    <div className="flex items-center gap-3 p-2.5 rounded-lg hover:bg-base-800 transition-colors group">
      <UserAvatar user={user} size="md" />

      <div className="flex-1 min-w-0">
        <div className="flex items-center gap-2">
          <span className="text-sm font-medium text-gray-200 truncate">
            {user.name}
          </span>
          {isCurrentUser && (
            <span className="px-1.5 py-0.5 text-[10px] bg-accent-cyan/20 text-accent-cyan rounded font-medium">
              我
            </span>
          )}
        </div>

        {cursorInfo && (
          <div className="flex items-center gap-1.5 mt-0.5">
            <Clock className="w-3 h-3 text-gray-500" />
            <span className="text-xs text-gray-500 font-mono">
              帧 {cursorInfo.frameIndex + 1}
            </span>
            <span className="text-xs text-gray-600">·</span>
            <span className="text-xs text-gray-500 font-mono">
              {formatTime(frameToTime(cursorInfo.frameIndex, frameRate))}
            </span>
          </div>
        )}
      </div>

      <div
        className="w-3 h-3 rounded-full flex-shrink-0"
        style={{ backgroundColor: user.color || getAvatarColor(user.id) }}
      />
    </div>
  );
};

export const UserList: React.FC = () => {
  const { users, currentUser, remoteCursors, project, isCollabConnected } =
    useVideoStore();

  const userList = Array.from(users.values());
  const { frameRate } = project;

  if (!isCollabConnected) {
    return (
      <div className="flex flex-col w-64 bg-base-900 rounded-xl overflow-hidden">
        <div className="flex items-center gap-2 px-4 py-3 bg-base-850 border-b border-base-700">
          <Users className="w-4 h-4 text-gray-500" />
          <h3 className="font-medium text-gray-500">在线用户</h3>
        </div>
        <div className="flex flex-col items-center justify-center p-8 text-center">
          <Circle className="w-8 h-8 text-gray-600 mb-2" />
          <p className="text-xs text-gray-500">未连接到协作会话</p>
          <p className="text-xs text-gray-600 mt-1">在工具栏中开启协作模式</p>
        </div>
      </div>
    );
  }

  return (
    <div className="flex flex-col w-64 bg-base-900 rounded-xl overflow-hidden">
      <div className="flex items-center justify-between px-4 py-3 bg-base-850 border-b border-base-700">
        <div className="flex items-center gap-2">
          <Users className="w-4 h-4 text-accent-cyan" />
          <h3 className="font-medium text-gray-200">在线用户</h3>
        </div>
        <div className="flex items-center gap-1">
          <span className="w-2 h-2 bg-green-500 rounded-full animate-pulse" />
          <span className="text-xs text-gray-400">{userList.length}</span>
        </div>
      </div>

      <div className="flex-1 overflow-y-auto p-2 space-y-1">
        {userList.length === 0 ? (
          <div className="flex flex-col items-center justify-center py-8 text-center">
            <Users className="w-8 h-8 text-gray-600 mb-2" />
            <p className="text-xs text-gray-500">暂无其他用户</p>
          </div>
        ) : (
          userList.map((user) => (
            <UserListItem
              key={user.id}
              user={user}
              isCurrentUser={currentUser?.id === user.id}
              cursorInfo={remoteCursors.get(user.id)}
              frameRate={frameRate}
            />
          ))
        )}
      </div>
    </div>
  );
};
