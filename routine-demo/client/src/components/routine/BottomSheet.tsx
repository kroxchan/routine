import React from 'react';
import {
  Drawer,
  DrawerContent,
  DrawerDescription,
  DrawerHeader,
  DrawerTitle,
} from '../ui/drawer';

interface BottomSheetProps {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  title: string;
  description?: string;
  children: React.ReactNode;
}

export const BottomSheet: React.FC<BottomSheetProps> = ({
  open,
  onOpenChange,
  title,
  description,
  children,
}) => {
  return (
    <Drawer open={open} onOpenChange={onOpenChange} repositionInputs={false}>
      <DrawerContent
        className="app-bottom-sheet max-w-[430px] mx-auto rounded-t-[24px] border-t !mt-0 max-h-[86dvh] flex flex-col outline-none"
        style={{
          backgroundColor: 'var(--c-sheet)',
          color: 'var(--c-fg)',
          borderColor: 'var(--c-line)',
        }}
      >
        <DrawerHeader className="px-6 pt-3 pb-2 text-left shrink-0">
          <DrawerTitle
            className="text-[15px] font-medium tracking-wide"
            style={{ color: 'var(--c-fg)' }}
          >
            {title}
          </DrawerTitle>
          {description && (
            <DrawerDescription
              className="text-xs mt-0.5"
              style={{ color: 'var(--c-fg2)' }}
            >
              {description}
            </DrawerDescription>
          )}
        </DrawerHeader>
        <div
          data-scrollable="true"
          className="flex-1 min-h-0 overflow-y-auto overscroll-contain px-6 pb-[max(1.5rem,calc(env(safe-area-inset-bottom)+0.75rem))] pt-1"
        >
          {children}
        </div>
      </DrawerContent>
    </Drawer>
  );
};
