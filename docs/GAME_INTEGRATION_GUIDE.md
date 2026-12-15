# YUNO — Hướng dẫn nhúng Game (AI Specification)

Tài liệu này mô tả chuẩn kiến trúc và quy trình từng bước để AI/kỹ sư tích hợp thêm game mới vào hệ thống **YUNO**.

YUNO hỗ trợ 2 cơ chế game:
1. **Native Game** (chạy trực tiếp trong TV OS tại `apps/screen`): Ưu tiên cho game nhẹ, arcade/puzzle, cần custom UI 10-foot cho TV và điều khiển mượt qua D-Pad / Adaptive Gamepad.
2. **External Web Game** (mở URL ngoài qua `apps/extension/game_bridge.js`): Dùng cho web game có sẵn mà không cần port lại lõi game.

---

## PHẦN 1: Nhúng Native Game (`apps/screen`)

### 1. Tạo component game mới
Tạo file tại `apps/screen/src/views/games/Game<Name>.tsx` và implement interface `NativeGameProps` từ `apps/screen/src/views/games/types.ts`:

```ts
export interface NativeGameProps {
  lastDpad?: {
    key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back';
    seq: number;
  } | null;
  lastGameInput?: {
    kind: 'key' | 'pointer_move' | 'pointer_click' | 'smart_action';
    action?: 'down' | 'up' | 'tap';
    key?: string;
    code?: string;
    dx?: number;
    dy?: number;
    button?: 'left' | 'right';
    seq: number;
  } | null;
  onBack: () => void;
}
```

### 2. Quy tắc bắt buộc khi xử lý Input & UI TV
- **Deduplicate bằng `seq`**: Luôn lưu `lastSeqRef` riêng cho `lastDpad.seq` và `lastGameInput.seq` để tránh xử lý lặp cùng 1 packet khi React re-render.
- **Hỗ trợ song song các nguồn input**:
  1. `lastDpad` (khi người dùng dùng D-Pad cơ bản trên Remote).
  2. `lastGameInput` (khi điện thoại tự chuyển sang Adaptive Gamepad theo `profile`):
     - `kind === 'key'` (`action: 'down' | 'up' | 'tap'`): map `key` / `code` (ví dụ `ArrowUp`, `ArrowDown`, `ArrowLeft`, `ArrowRight`, `Space`, `Enter`, `KeyW`...).
     - `kind === 'smart_action'`: map nút hành động chính (nhảy / bắt đầu / bắn).
     - `kind === 'pointer_move'` / `pointer_click`: dùng cho game cần chuột ảo.
  3. **Bàn phím vật lý**: Lắng nghe `window.addEventListener('keydown', ...)` để TV vẫn chơi được bằng bàn phím; phím `Escape` / `Backspace` hoặc `dpad === 'back'` phải gọi `onBack()`.
- **Auto-start từ Gamepad**: Đảm bảo `enter`, `Space`, hoặc `smart_action` có thể bắt đầu và chơi lại game từ màn hình Start / Game Over mà không cần chuột.
- **Scale cho TV (10-foot UI)**: Thiết kế full-viewport (`h-full w-full`), bố cục rõ ràng ở 1080p/4K, không bị tràn khung hoặc chữ quá nhỏ.

### 3. Đăng ký Game vào Protocol & ArcadeView
1. **`packages/protocol/src/webGames.ts`**:
   - Thêm `<id>` mới vào union `nativeGameId?: 'snake' | '2048' | 'tetris' | 'flappy' | 'dino' | '<new_id>'`.
   - Thêm entry vào mảng `WEB_GAMES` (đặt ở nhóm đầu nếu là native arcade/puzzle):
     - `id`, `title`, `subtitle`, `url` (fallback/metadata), `nativeGameId: '<new_id>'`, `profile` (`'arcade' | 'dpad' | 'mouse' | 'fps'`), `accent` (Tailwind gradient/border).
2. **`apps/screen/src/views/ArcadeView.tsx`**:
   - Thêm `'<new_id>'` vào `ArcadeMode` và `resolveInitialMode()`.
   - Cập nhật `renderGameIcon()` nếu có icon riêng cho `<new_id>`.
   - Render `<Game<Name> lastDpad={lastDpad} lastGameInput={lastGameInput} onBack={...} />` khi `mode === '<new_id>'`.
   - Khi chọn game, đảm bảo gọi `onSelectProfile?.(game.profile)` để Mobile Remote tự nhảy đúng layout Gamepad tương ứng.

---

## PHẦN 2: Nhúng External Web Game (`@yuno/protocol` + `apps/extension`)

### 1. Đăng ký URL & Profile Gamepad
Trong `packages/protocol/src/webGames.ts`:
- Thêm entry vào `WEB_GAMES` **không có** `nativeGameId`.
- Gán `profile` phù hợp (`'dpad'`, `'arcade'`, `'mouse'`, `'fps'`) và `iconUrl` (favicon/logo chuẩn của game đó; nếu bỏ trống UI sẽ fallback qua Google Favicons).

### 2. Tùy biến DOM / Nút bấm Web Game (nếu cần)
Trong `apps/extension/game_bridge.js`:
- `game_bridge.js` tự động chuyển `screen.game_input` và `screen.dpad` thành `KeyboardEvent` / `MouseEvent` / con trỏ ảo trên trang web game.
- Nếu web game ngoài có nút Play / Retry không phản hồi phím chuẩn (ví dụ chỉ nhận click chuột), bổ sung selector hoặc hook `smart_action` / `Enter` theo `location.hostname` ngay trong `game_bridge.js`.

---

## PHẦN 3: Kiểm tra sau khi nhúng
1. Build protocol trước nếu có sửa `packages/protocol`:
   ```bash
   npm --workspace=@yuno/protocol run build
   ```
2. Build TV Screen:
   ```bash
   npm --workspace=@yuno/screen run build
   ```
3. Chạy test & kiểm tra cú pháp extension (nếu có sửa `apps/extension`):
   ```bash
   npm test
   node --check apps/extension/game_bridge.js
   ```
