import React from 'react';
import { ColorPicker, Form } from 'antd';
import { CATEGORY_COLOR_POOL } from '../../utils/categoryColors';

/** "Color" form item of the category modals: a hex color (`#rrggbb`) picked freely or from the pool presets. */
export const CategoryColorField: React.FC = () => (
  <Form.Item
    name="color"
    label="Color"
    rules={[{ required: true, message: 'Please pick a color' }]}
    getValueFromEvent={(color: { toHexString: () => string }) => color.toHexString()}
  >
    <ColorPicker disabledAlpha showText format="hex" presets={[{ label: 'Colors', colors: CATEGORY_COLOR_POOL }]} />
  </Form.Item>
);
