import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { App } from '@/App';
/* Why: 由 glass-utilities.css 统一按 theme -> base -> components -> utilities 顺序编排导入，避免开发态多样式标签竞态导致 preflight 覆盖组件内边距 */
import '@/glass-utilities.css';

createRoot(document.getElementById('root')!).render(
  <StrictMode>
    <App />
  </StrictMode>,
);
