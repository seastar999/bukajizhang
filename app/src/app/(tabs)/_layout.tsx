import React from 'react';
import { NativeTabs } from 'expo-router/native-tabs';
import { useTheme } from '../../theme';
import { useAddSheet } from '../../components/AddSheetHost';

export default function TabsLayout() {
  const t = useTheme();
  const { openAdd } = useAddSheet();

  return (
    <NativeTabs minimizeBehavior="onScrollDown" tintColor={t.accent}>
      <NativeTabs.Trigger name="index" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>首页</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'house', selected: 'house.fill' }} />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="ai" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>AI</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="sparkles" />
      </NativeTabs.Trigger>

      {/*
        中间「记一笔」入口：
        不设 prominent（否则 iOS 会把它单独分离到最右侧），使其稳稳居中在系统原生液态玻璃底栏正中间；
        点击只触发 tabPress 打开底部记一笔面板，不切换当前页面。
      */}
      <NativeTabs.Trigger
        name="add"
        disabled
        listeners={{
          tabPress: () => {
            openAdd();
          },
        }}
      >
        <NativeTabs.Trigger.Label>记一笔</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="plus.circle.fill" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="rules" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>规则</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf="slider.horizontal.3" />
      </NativeTabs.Trigger>

      <NativeTabs.Trigger name="mine" disableAutomaticContentInsets>
        <NativeTabs.Trigger.Label>我的</NativeTabs.Trigger.Label>
        <NativeTabs.Trigger.Icon sf={{ default: 'person', selected: 'person.fill' }} />
      </NativeTabs.Trigger>
    </NativeTabs>
  );
}
