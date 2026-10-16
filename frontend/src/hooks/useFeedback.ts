import React from 'react';
import { App as AntdApp } from 'antd';
import { LoadingOutlined } from '@ant-design/icons';

export interface FeedbackOptions {
  description?: React.ReactNode;
  duration?: number;
  key?: React.Key;
  onClose?: () => void;
}

export interface FeedbackApi {
  success: (
    content: React.ReactNode | { content: React.ReactNode; key?: React.Key; duration?: number; description?: React.ReactNode },
    optionsOrDesc?: React.ReactNode | FeedbackOptions | number
  ) => void;
  error: (
    content: React.ReactNode | { content: React.ReactNode; key?: React.Key; duration?: number; description?: React.ReactNode },
    optionsOrDesc?: React.ReactNode | FeedbackOptions | number
  ) => void;
  warning: (
    content: React.ReactNode | { content: React.ReactNode; key?: React.Key; duration?: number; description?: React.ReactNode },
    optionsOrDesc?: React.ReactNode | FeedbackOptions | number
  ) => void;
  info: (
    content: React.ReactNode | { content: React.ReactNode; key?: React.Key; duration?: number; description?: React.ReactNode },
    optionsOrDesc?: React.ReactNode | FeedbackOptions | number
  ) => void;
  loading: (content: React.ReactNode, duration?: number) => () => void;
  destroy: (key?: React.Key) => void;
}

/**
 * useFeedback provides closeable, non-obtrusive toast notifications
 * replacing standard modal-blocking messages. Notifications appear in the
 * top-right corner, feature an explicit close button, can be dismissed by clicking
 * anywhere on the card, and include a subtle progress bar.
 */
export const useFeedback = (): FeedbackApi => {
  const { notification } = AntdApp.useApp();
  const notificationRef = React.useRef(notification);
  notificationRef.current = notification;

  return React.useMemo<FeedbackApi>(() => {
    const parseArgs = (
      content: React.ReactNode | { content: React.ReactNode; key?: React.Key; duration?: number; description?: React.ReactNode },
      optionsOrDesc?: React.ReactNode | FeedbackOptions | number
    ): { title: React.ReactNode; description?: React.ReactNode; key?: React.Key; duration?: number; onClose?: () => void } => {
      if (content && typeof content === 'object' && 'content' in content && !React.isValidElement(content)) {
        const obj = content as { content: React.ReactNode; key?: React.Key; duration?: number; description?: React.ReactNode };
        return {
          title: obj.content,
          description: obj.description,
          key: obj.key,
          duration: obj.duration,
        };
      }

      if (typeof optionsOrDesc === 'number') {
        return { title: content, duration: optionsOrDesc };
      }

      if (
        optionsOrDesc &&
        typeof optionsOrDesc === 'object' &&
        !React.isValidElement(optionsOrDesc) &&
        ('description' in optionsOrDesc || 'duration' in optionsOrDesc || 'key' in optionsOrDesc || 'onClose' in optionsOrDesc)
      ) {
        const opts = optionsOrDesc as FeedbackOptions;
        return {
          title: content,
          description: opts.description,
          key: opts.key,
          duration: opts.duration,
          onClose: opts.onClose,
        };
      }

      return {
        title: content,
        description: optionsOrDesc as React.ReactNode,
      };
    };

    const showNotification = (
      type: 'success' | 'error' | 'info' | 'warning',
      content: React.ReactNode | { content: React.ReactNode; key?: React.Key; duration?: number; description?: React.ReactNode },
      optionsOrDesc?: React.ReactNode | FeedbackOptions | number
    ) => {
      const { title, description, key: userKey, duration, onClose } = parseArgs(content, optionsOrDesc);
      const key = userKey ?? `feedback-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;

      notificationRef.current[type]({
        key,
        message: title,
        description,
        duration: duration ?? 3.5,
        showProgress: true,
        closable: true,
        onClick: () => {
          notificationRef.current.destroy(key);
        },
        onClose,
        style: {
          cursor: 'pointer',
        },
      });
    };

    return {
      success: (content, optionsOrDesc) => showNotification('success', content, optionsOrDesc),
      error: (content, optionsOrDesc) => showNotification('error', content, optionsOrDesc),
      warning: (content, optionsOrDesc) => showNotification('warning', content, optionsOrDesc),
      info: (content, optionsOrDesc) => showNotification('info', content, optionsOrDesc),
      loading: (content: React.ReactNode, duration: number = 0) => {
        const key = `loading-${Date.now()}`;
        notificationRef.current.open({
          key,
          message: content,
          icon: React.createElement(LoadingOutlined, { style: { color: '#1677ff' } }),
          duration: duration === 0 ? 0 : duration,
          closable: true,
          onClick: () => {
            notificationRef.current.destroy(key);
          },
          onClose: () => {
            notificationRef.current.destroy(key);
          },
          style: {
            cursor: 'pointer',
          },
        });
        return () => {
          notificationRef.current.destroy(key);
        };
      },
      destroy: (key?: React.Key) => {
        notificationRef.current.destroy(key);
      },
    };
  }, []);
};
