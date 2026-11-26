import { extension_settings, getContext } from '../../../extensions.js';
import { saveSettingsDebounced } from '../../../../script.js';

const MODULE_NAME = 'hd_movable_avatar';

const defaultSettings = {
  enabled: true,
  hdEnabled: true,
  dragEnabled: true,
  positions: {}
};

function loadSettings() {
  extension_settings[MODULE_NAME] = extension_settings[MODULE_NAME] || {};
  for (const key of Object.keys(defaultSettings)) {
    if (extension_settings[MODULE_NAME][key] === undefined) {
      extension_settings[MODULE_NAME][key] = structuredClone(defaultSettings[key]);
    }
  }
}

// 获取高清原图路径（将缩略图参数还原为原始角色卡高清图）
function getOriginalAvatarSrc(src) {
  if (!src) return src;
  try {
    const url = new URL(src, window.location.origin);
    if (url.pathname.includes('/thumbnail')) {
      const type = url.searchParams.get('type');
      const file = url.searchParams.get('file');
      if (type === 'avatar' && file) {
        return `/characters/${encodeURIComponent(file)}`;
      }
      if (type === 'persona' && file) {
        return `/User Avatars/${encodeURIComponent(file)}`;
      }
    }
  } catch (e) {
    // 忽略非标准 URL
  }
  return src;
}

// 获取当前消息对应的角色标识
function getCharKey(mesEl) {
  const chName = mesEl?.getAttribute('ch_name');
  if (chName) return `char_${chName}`;
  const context = getContext();
  return context?.name2 ? `char_${context.name2}` : 'default';
}

// 将保存的位移与缩放应用到单条消息头像
function applyAvatarTransform(mesEl) {
  const settings = extension_settings[MODULE_NAME];
  const img = mesEl.querySelector('.mesAvatarWrapper .avatar img, .avatar img');
  if (!img) return;

  // 1. 替换为超高清原图
  if (settings.enabled && settings.hdEnabled) {
    const currentSrc = img.getAttribute('src');
    const hdSrc = getOriginalAvatarSrc(currentSrc);
    if (hdSrc && hdSrc !== currentSrc) {
      img.setAttribute('src', hdSrc);
    }
    img.classList.add('hd-avatar-crisp');
  } else {
    img.classList.remove('hd-avatar-crisp');
  }

  // 2. 应用该角色专属的构图偏移与缩放
  const key = getCharKey(mesEl);
  const pos = settings.positions[key] || { x: 50, y: 20, scale: 1 };

  if (settings.enabled && settings.dragEnabled) {
    img.style.setProperty('object-position', `${pos.x}% ${pos.y}%`, 'important');
    img.style.setProperty('transform', `scale(${pos.scale})`, 'important');
    img.style.setProperty('transform-origin', `${pos.x}% ${pos.y}%`, 'important');
    img.classList.add('movable-avatar-active');
  } else {
    img.style.removeProperty('object-position');
    img.style.removeProperty('transform');
    img.style.removeProperty('transform-origin');
    img.classList.remove('movable-avatar-active');
  }
}

// 刷新当前聊天界面所有消息头像
function refreshAllAvatars() {
  document.querySelectorAll('#chat .mes').forEach(applyAvatarTransform);
}

// 同步更新同角色所有楼层的头像位置
function updateCharPosition(key, x, y, scale) {
  extension_settings[MODULE_NAME].positions[key] = {
    x: Math.max(0, Math.min(100, Number(x.toFixed(1)))),
    y: Math.max(0, Math.min(100, Number(y.toFixed(1)))),
    scale: Math.max(1, Math.min(3, Number(scale.toFixed(2))))
  };
  refreshAllAvatars();
  saveSettingsDebounced();
}

// 绑定鼠标/触摸拖拽与 Shift+滚轮缩放事件
function bindDragEvents() {
  const chatEl = document.getElementById('chat');
  if (!chatEl) return;

  let isDragging = false;
  let startX = 0;
  let startY = 0;
  let startPos = { x: 50, y: 20, scale: 1 };
  let activeKey = null;
  let activeBox = null;

  const onPointerDown = (e) => {
    const settings = extension_settings[MODULE_NAME];
    if (!settings.enabled || !settings.dragEnabled) return;

    const avatarBox = e.target.closest('.mesAvatarWrapper .avatar');
    if (!avatarBox) return;

    const mesEl = avatarBox.closest('.mes');
    if (!mesEl) return;

    // 仅响应鼠标左键或单指触摸
    if (e.pointerType === 'mouse' && e.button !== 0) return;

    isDragging = true;
    startX = e.clientX;
    startY = e.clientY;
    activeKey = getCharKey(mesEl);
    activeBox = avatarBox;
    startPos = { ...(settings.positions[activeKey] || { x: 50, y: 20, scale: 1 }) };

    avatarBox.classList.add('is-dragging');
    avatarBox.setPointerCapture(e.pointerId);
    e.preventDefault();
  };

  const onPointerMove = (e) => {
    if (!isDragging || !activeBox || !activeKey) return;

    const rect = activeBox.getBoundingClientRect();
    if (!rect.width || !rect.height) return;

    // 拖动手势方向与 object-position 百分比映射（向右拖让画面左移显示右侧内容）
    const dx = ((e.clientX - startX) / rect.width) * 100;
    const dy = ((e.clientY - startY) / rect.height) * 100;

    const newX = startPos.x - dx;
    const newY = startPos.y - dy;

    updateCharPosition(activeKey, newX, newY, startPos.scale);
  };

  const onPointerUp = (e) => {
    if (!isDragging) return;
    isDragging = false;
    if (activeBox) {
      activeBox.classList.remove('is-dragging');
      try {
        activeBox.releasePointerCapture(e.pointerId);
      } catch (_) {}
    }
    activeBox = null;
    activeKey = null;
  };

  // 双击头像重置该角色构图到默认居中
  const onDoubleClick = (e) => {
    const settings = extension_settings[MODULE_NAME];
    if (!settings.enabled || !settings.dragEnabled) return;

    const avatarBox = e.target.closest('.mesAvatarWrapper .avatar');
    if (!avatarBox) return;

    const mesEl = avatarBox.closest('.mes');
    const key = getCharKey(mesEl);
    updateCharPosition(key, 50, 20, 1);
    toastr.info('已重置当前角色头像构图位置');
  };

  // Shift + 滚轮缩放头像细节
  const onWheel = (e) => {
    const settings = extension_settings[MODULE_NAME];
    if (!settings.enabled || !settings.dragEnabled || !e.shiftKey) return;

    const avatarBox = e.target.closest('.mesAvatarWrapper .avatar');
    if (!avatarBox) return;

    e.preventDefault();
    const mesEl = avatarBox.closest('.mes');
    const key = getCharKey(mesEl);
    const cur = settings.positions[key] || { x: 50, y: 20, scale: 1 };
    const delta = e.deltaY < 0 ? 0.08 : -0.08;
    updateCharPosition(key, cur.x, cur.y, cur.scale + delta);
  };

  chatEl.addEventListener('pointerdown', onPointerDown);
  chatEl.addEventListener('pointermove', onPointerMove);
  chatEl.addEventListener('pointerup', onPointerUp);
  chatEl.addEventListener('pointercancel', onPointerUp);
  chatEl.addEventListener('dblclick', onDoubleClick);
  chatEl.addEventListener('wheel', onWheel, { passive: false });
}

// 在酒馆扩展设置面板添加开关与重置按钮
function addSettingsUI() {
  const settingsHtml = `
    <div id="hd_movable_avatar_settings" class="extension_container">
      <div class="inline-drawer">
        <div class="inline-drawer-toggle inline-drawer-header">
          <b>超高清可移动头像 (HD Movable Avatar)</b>
          <div class="inline-drawer-icon fa-solid fa-circle-chevron-down down"></div>
        </div>
        <div class="inline-drawer-content">
          <label class="checkbox_label" for="hd_avatar_enable">
            <input id="hd_avatar_enable" type="checkbox" />
            <span>启用插件总开关</span>
          </label>
          <label class="checkbox_label" for="hd_avatar_hq">
            <input id="hd_avatar_hq" type="checkbox" />
            <span>聊天头像强制加载超高清原图</span>
          </label>
          <label class="checkbox_label" for="hd_avatar_drag">
            <input id="hd_avatar_drag" type="checkbox" />
            <span>允许直接拖动调整头像位置（双击头像还原）</span>
          </label>
          <div style="margin-top: 8px;">
            <div id="hd_avatar_reset_all" class="menu_button menu_button_icon">
              <i class="fa-solid fa-rotate-left"></i>
              <span>重置所有角色头像位置</span>
            </div>
          </div>
          <small style="opacity: 0.75; display: block; margin-top: 6px;">
            操作提示：直接按住相机内的头像拖动可调整构图；电脑端按住 Shift + 滚轮可放大/缩小；双击头像恢复默认。
          </small>
        </div>
      </div>
    </div>
  `;

  $('#extensions_settings2').append(settingsHtml);

  const settings = extension_settings[MODULE_NAME];
  $('#hd_avatar_enable').prop('checked', settings.enabled).on('change', function () {
    settings.enabled = Boolean($(this).prop('checked'));
    refreshAllAvatars();
    saveSettingsDebounced();
  });

  $('#hd_avatar_hq').prop('checked', settings.hdEnabled).on('change', function () {
    settings.hdEnabled = Boolean($(this).prop('checked'));
    refreshAllAvatars();
    saveSettingsDebounced();
  });

  $('#hd_avatar_drag').prop('checked', settings.dragEnabled).on('change', function () {
    settings.dragEnabled = Boolean($(this).prop('checked'));
    refreshAllAvatars();
    saveSettingsDebounced();
  });

  $('#hd_avatar_reset_all').on('click', function () {
    settings.positions = {};
    refreshAllAvatars();
    saveSettingsDebounced();
    toastr.success('已清空所有角色的头像偏移记录');
  });
}

jQuery(async () => {
  loadSettings();
  addSettingsUI();
  bindDragEvents();
  refreshAllAvatars();

  // 监听新消息生成或切换聊天记录，自动应用高清原图与保存的构图
  const chatEl = document.getElementById('chat');
  if (chatEl) {
    const observer = new MutationObserver((mutations) => {
      for (const m of mutations) {
        m.addedNodes.forEach((node) => {
          if (node.nodeType === 1) {
            if (node.classList?.contains('mes')) {
              applyAvatarTransform(node);
            } else {
              node.querySelectorAll?.('.mes').forEach(applyAvatarTransform);
            }
          }
        });
      }
    });
    observer.observe(chatEl, { childList: true, subtree: true });
  }
});
