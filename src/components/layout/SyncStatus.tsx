import React, { useEffect, useState } from 'react';
import { CloudUpload } from 'lucide-react';
import { flushQueue, onQueueChange, pendingItems } from '../../services/syncQueue';
import type { SyncItem } from '../../services/offlineStorage';

/** Shows only when something is still waiting on this device. */
export const SyncStatus: React.FC = () => {
  const [items, setItems] = useState<SyncItem[]>([]);

  useEffect(() => {
    let live = true;
    const refresh = () => void pendingItems().then((i) => live && setItems(i));
    refresh();
    const stop = onQueueChange(refresh);
    return () => {
      live = false;
      stop();
    };
  }, []);

  if (items.length === 0) return null;
  const rejected = items.filter((i) => i.rejected);
  const text = rejected.length > 0 ? `${rejected.length} not accepted` : `${items.length} waiting to sync`;
  return (
    <button
      id="sync-status"
      type="button"
      onClick={() => void flushQueue()}
      title={items.find((i) => i.last_error)?.last_error || 'Saved on this device. Click to send now.'}
      className={`nb-btn flex items-center gap-1.5 px-2.5 py-1 rounded-full font-mono text-[10px] font-bold uppercase ${
        rejected.length > 0 ? 'bg-rose-700 text-white' : 'bg-[#FFE14D] text-[#111111]'
      }`}
    >
      <CloudUpload className="w-3.5 h-3.5" />
      <span>{text}</span>
    </button>
  );
};
