// Adapted from StaffDeck (https://github.com/OpenBMB/StaffDeck)
// frontend-enterprise/src/pages/chat/components/ChatEmptyState.tsx and the
// empty-state classes of pages/chat/chatPageStyles.ts
// @ 8d8293284082dba7eb76181391dc2f9ee6de55f6, Apache License 2.0
// (see ../third_party/staffdeck/LICENSE).
// Modified for AsBot: greets the signed-in employee instead of introducing a
// digital employee; the avatar illustration, team card, profile tags and stats
// are dropped; the text is translated and the colours come from theme tokens.
import type { ReactNode } from 'react';
import { useTranslation } from 'react-i18next';

function greetingFontSize(displayName: string): number {
  const length = Array.from(displayName).length;
  return length > 20 ? 20 : length > 12 ? 24 : length > 6 ? 30 : 36;
}

/** The home page's greeting card above the composer. */
export function EmployeeGreeting({
  name,
  children,
}: {
  /** The signed-in employee's name; empty while it loads. */
  name: string;
  /** The composer, under the greeting. */
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const title = name
    ? t('workbench.home.greeting', { name })
    : t('workbench.home.greetingAnonymous');
  return (
    <div className="mx-auto flex w-full max-w-[640px] flex-col gap-4 px-4 pt-[8vh]">
      <div
        data-testid="workbench-greeting"
        className="bg-muted flex w-full flex-col gap-2 rounded-[20px] px-6 py-5"
      >
        <h1
          className="text-foreground max-w-full leading-tight font-semibold [overflow-wrap:anywhere]"
          style={{ fontSize: `${greetingFontSize(title)}px` }}
        >
          {title}
        </h1>
        <p className="text-muted-foreground text-base font-medium">
          {t('workbench.home.subtitle')}
        </p>
      </div>
      {children}
    </div>
  );
}
