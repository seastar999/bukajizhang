import React from 'react';
import { Ionicons, MaterialCommunityIcons, MaterialIcons } from '@expo/vector-icons';

/**
 * 统一图标渲染。
 *
 * 默认用 Ionicons；支持前缀切换到其它图标库：
 *   mci:parking      → MaterialCommunityIcons
 *   md:local-parking → MaterialIcons
 *
 * 这样「停车」「牙齿」这种 Ionicons 里没有的图标也能用上。
 */
export const AppIcon = React.memo(function AppIcon({
  name,
  size,
  color,
}: {
  name: string;
  size: number;
  color: string;
}) {
  if (name.startsWith('mci:')) {
    return (
      <MaterialCommunityIcons
        name={name.slice(4) as any}
        size={size}
        color={color}
      />
    );
  }
  if (name.startsWith('md:')) {
    return <MaterialIcons name={name.slice(3) as any} size={size} color={color} />;
  }
  return <Ionicons name={name as any} size={size} color={color} />;
});
