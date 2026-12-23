import React from 'react';
import { Pressable, Text, View } from 'react-native';

type Props = { children: React.ReactNode };
type State = { error: Error | null };

/**
 * 最后一道兜底：某个页面因为脏数据/第三方原生错误崩了，
 * 也至少给用户一个可恢复的界面，而不是整屏白掉。
 */
export class ErrorBoundary extends React.Component<Props, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('[bukajizhang] UI error', error, info.componentStack);
  }

  private retry = () => {
    this.setState({ error: null });
  };

  render() {
    if (!this.state.error) return this.props.children;

    return (
      <View
        style={{
          flex: 1,
          alignItems: 'center',
          justifyContent: 'center',
          paddingHorizontal: 32,
          backgroundColor: '#F5F6F8',
        }}
      >
        <Text style={{ fontSize: 18, fontWeight: '700', color: '#1C1C1E' }}>
          页面出了点问题
        </Text>
        <Text
          style={{
            fontSize: 13,
            lineHeight: 20,
            color: '#6B6B70',
            textAlign: 'center',
            marginTop: 10,
          }}
        >
          账目数据还在本机，没有丢失。可以点下面重试。
        </Text>
        <Pressable
          onPress={this.retry}
          style={{
            marginTop: 20,
            paddingHorizontal: 24,
            paddingVertical: 11,
            borderRadius: 12,
            backgroundColor: '#0A84FF',
          }}
        >
          <Text style={{ color: '#fff', fontSize: 14, fontWeight: '600' }}>重试</Text>
        </Pressable>
      </View>
    );
  }
}
