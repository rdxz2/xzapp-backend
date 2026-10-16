import React, { useEffect, useRef, useState } from 'react';
import { Button, theme } from 'antd';
import { LeftOutlined, LockOutlined, PlusOutlined, RightOutlined } from '@ant-design/icons';
import type { Category } from '../../../types';
import { useSwipe } from './useSwipe';
import { getLastCategoryId, rememberCategory } from '../../../utils/transactionsLocation';

interface MobileCategoryViewProps {
  boardId: number;
  categories: Category[];
  boardRef: React.RefObject<HTMLDivElement | null>;
  onAddCategory: () => void;
  renderColumn: (category: Category) => React.ReactNode;
}

/**
 * Mobile layout: one category at a time, a sticky pill switcher (with a dashed "Add" pill
 * after the last category), and horizontal swipe to move between categories.
 * The selected category is remembered per board on this device (mount with `key={boardId}`).
 */
export const MobileCategoryView: React.FC<MobileCategoryViewProps> = ({
  boardId,
  categories,
  boardRef,
  onAddCategory,
  renderColumn,
}) => {
  const { token } = theme.useToken();
  const [selectedCategoryId, setSelectedCategoryIdState] = useState<number | null>(() => getLastCategoryId(boardId));
  const setSelectedCategoryId = (id: number) => {
    setSelectedCategoryIdState(id);
    rememberCategory(boardId, id);
  };

  // Fall back to the first category when the selection is not shown in this MOB (the memory is kept)
  const activeCategory = categories.find((c) => c.id === selectedCategoryId) || categories[0];
  const currentIndex = categories.indexOf(activeCategory);

  const goPrev = () => {
    if (currentIndex > 0) setSelectedCategoryId(categories[currentIndex - 1].id);
  };
  const goNext = () => {
    if (currentIndex < categories.length - 1) setSelectedCategoryId(categories[currentIndex + 1].id);
  };
  const swipeHandlers = useSwipe(goNext, goPrev);

  // Keep the active pill visible in the horizontally scrolling switcher
  const activeTabRef = useRef<HTMLElement | null>(null);
  useEffect(() => {
    activeTabRef.current?.scrollIntoView({ behavior: 'smooth', block: 'nearest', inline: 'center' });
  }, [activeCategory?.id]);

  if (!activeCategory) {
    return (
      <Button
        type="dashed"
        style={{
          width: '100%',
          height: 160,
          display: 'flex',
          flexDirection: 'column',
          alignItems: 'center',
          justifyContent: 'center',
        }}
        onClick={onAddCategory}
        icon={<PlusOutlined />}
      >
        Add Category
      </Button>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', width: '100%' }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          gap: 6,
          marginBottom: 8,
          width: '100%',
          position: 'sticky',
          top: 0,
          zIndex: 5,
          background: token.colorBgLayout,
          padding: '4px 0',
        }}
      >
        <Button
          size="small"
          icon={<LeftOutlined />}
          disabled={currentIndex <= 0}
          onClick={goPrev}
          aria-label="Previous Category"
        />
        <div
          style={{
            flex: 1,
            minWidth: 0,
            overflowX: 'auto',
            whiteSpace: 'nowrap',
            display: 'flex',
            alignItems: 'center',
            gap: 6,
            padding: '2px 0',
            scrollbarWidth: 'none',
          }}
        >
          {categories.map((cat) => {
            const isSelected = cat.id === activeCategory.id;
            return (
              <Button
                key={cat.id}
                ref={isSelected ? (el) => { activeTabRef.current = el; } : undefined}
                size="small"
                type={isSelected ? 'primary' : 'default'}
                icon={cat.is_income ? <LockOutlined /> : undefined}
                onClick={() => setSelectedCategoryId(cat.id)}
                style={{
                  borderRadius: 16,
                  fontWeight: isSelected ? 600 : 400,
                  fontSize: 12,
                  flexShrink: 0,
                }}
              >
                {cat.name}
              </Button>
            );
          })}
          <Button
            size="small"
            type="dashed"
            icon={<PlusOutlined />}
            onClick={onAddCategory}
            style={{ borderRadius: 16, fontSize: 12, flexShrink: 0 }}
          >
            Add
          </Button>
        </div>
        <Button
          size="small"
          icon={<RightOutlined />}
          disabled={currentIndex >= categories.length - 1}
          onClick={goNext}
          aria-label="Next Category"
        />
      </div>

      <div ref={boardRef} {...swipeHandlers} style={{ width: '100%' }}>
        {renderColumn(activeCategory)}
      </div>
    </div>
  );
};
