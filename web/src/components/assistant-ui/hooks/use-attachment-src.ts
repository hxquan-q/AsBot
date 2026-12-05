'use client';

import { useEffect, useState } from 'react';
import { useAuiState } from '@assistant-ui/react';

const useFileSrc = (file: File | undefined) => {
  const [entry, setEntry] = useState<{ file: File; url: string } | undefined>(
    undefined,
  );

  useEffect(() => {
    // The object URL is a browser resource whose lifetime has to straddle
    // commit, so allocation, revocation, and clearing the entry that names a
    // revoked URL all belong to the effect.
    if (!file) {
      setEntry(undefined);
      return;
    }

    const objectUrl = URL.createObjectURL(file);
    setEntry({ file, url: objectUrl });

    return () => {
      URL.revokeObjectURL(objectUrl);
    };
  }, [file]);

  return entry !== undefined && entry.file === file ? entry.url : undefined;
};

// AsBot: two primitive selectors replace the upstream `useShallow` object
// selector, so that zustand is not needed as a direct dependency.
export const useAttachmentSrc = () => {
  const file = useAuiState((s) =>
    s.attachment.type === 'image' ? s.attachment.file : undefined,
  );
  const src = useAuiState((s) =>
    s.attachment.type !== 'image' || s.attachment.file
      ? undefined
      : s.attachment.content?.filter((c) => c.type === 'image')[0]?.image,
  );

  return useFileSrc(file) ?? src;
};
