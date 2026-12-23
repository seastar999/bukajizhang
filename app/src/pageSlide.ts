import { Animated, Dimensions } from 'react-native';

/**
 * 「我的资产」推出时，主页跟着做视差。
 *
 * pageSlideX = 资产页在屏幕上的横向位移（0 = 完全展开，屏幕宽 = 完全推出）
 * 放在模块级，App 根部和资产页共用同一个 Animated.Value。
 */
const initialWidth = Dimensions.get('window').width;

export const pageSlideX = new Animated.Value(initialWidth);

/** 主页视差幅度：展开时主页往左偏 20% */
export const PARALLAX = 0.2;

/** 主页变暗的遮罩（随推出逐渐淡出） */
export function homeDimOpacity(width: number) {
  return pageSlideX.interpolate({
    inputRange: [0, width * 0.5, width],
    outputRange: [0.38, 0.16, 0],
    extrapolate: 'clamp',
  });
}

/** 主页视差位移（展开时左移，完全推出时回正） */
export function homeParallax(width: number) {
  return pageSlideX.interpolate({
    inputRange: [0, width],
    outputRange: [-width * PARALLAX, 0],
    extrapolate: 'clamp',
  });
}
