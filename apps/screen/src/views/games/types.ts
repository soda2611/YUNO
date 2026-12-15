export type DpadEvent = {
  key: 'up' | 'down' | 'left' | 'right' | 'enter' | 'back';
  seq: number;
};

export type GameInputPacket = {
  kind: 'key' | 'pointer_move' | 'pointer_click' | 'smart_action';
  action?: 'down' | 'up' | 'tap';
  key?: string;
  code?: string;
  dx?: number;
  dy?: number;
  button?: 'left' | 'right';
  seq: number;
};

export interface NativeGameProps {
  lastDpad?: DpadEvent | null;
  lastGameInput?: GameInputPacket | null;
  onBack: () => void;
}
