export const APP_VERSION = '1.0.3';

export type ReleaseNoteItem = {
  icon: string;
  color: string;
  title: string;
  desc: string;
};

export const CURRENT_RELEASE_NOTES: {
  version: string;
  headline: string;
  items: readonly ReleaseNoteItem[];
} = {
  version: APP_VERSION,
  headline: `咘咔记账 v${APP_VERSION}`,
  items: [
    {
      icon: 'mci:coffee-outline',
      color: '#18A96B',
      title: '全功能免费开放',
      desc: '所有记账、规则与端侧离线模型能力均免费使用，可在「我的」页面随心支持项目持续维护。',
    },
    {
      icon: 'sparkles-outline',
      color: '#4D96FF',
      title: '咘咔 AI 交互焕新',
      desc: '长按对话气泡弹出毛玻璃悬浮菜单，支持修改、复制、自由选择部分文本与分享；推理模型的思考过程默认折叠收纳，点击可展开查看。',
    },
    {
      icon: 'hardware-chip-outline',
      color: '#AF52DE',
      title: '离线模型选择更从容',
      desc: 'DeepSeek 新增 2.6 GB 与 3.3 GB 两档中量模型并补齐国内源；切换分组时下载进度收纳在筛选栏右侧，点击即可切回。',
    },
    {
      icon: 'color-palette-outline',
      color: '#FF9500',
      title: '外观与细节打磨',
      desc: '「我的 → 外观」改为紧凑单行排布，选中配色与桌面图标自动置顶；完善了账本备份恢复与界面动画细节。',
    },
  ],
};
