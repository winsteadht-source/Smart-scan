
export interface InventoryItem {
  id: string;
  name: string;
  category: string;
  count: number;
  minThreshold?: number; // Minimum stock level before warning
  lastDetected: Date;
  confidence: number;
  thumbnail?: string;
}

export interface ScanResult {
  itemName: string;
  category: string;
  quantity: number;
  confidence: number;
}
