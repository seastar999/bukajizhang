import React from 'react';
import { Redirect } from 'expo-router';

/**
 * 兜底未知路由：任何异常深链或未匹配路径都静默回到首页，绝不露出系统英文 Unmatched Route 页面。
 */
export default function NotFoundRedirect() {
  return <Redirect href="/" />;
}
