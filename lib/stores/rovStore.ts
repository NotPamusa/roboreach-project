import { create } from 'zustand';

interface ROVState {
  connected: boolean;
  rovId: string | null;
  setConnected: (status: boolean) => void;
  setRovId: (id: string | null) => void;
}

export const useROVStore = create<ROVState>((set) => ({
  connected: false,
  rovId: null,
  setConnected: (status) => set({ connected: status }),
  setRovId: (id) => set({ rovId: id }),
}));
