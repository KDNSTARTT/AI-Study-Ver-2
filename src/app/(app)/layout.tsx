import { getDataProvider } from "@/lib/data-provider";
import { getSessionProfile } from "@/lib/session-profile";

import Sidebar from "@/components/shell/sidebar";
import Topbar from "@/components/shell/topbar";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const provider = getDataProvider();
  const [profile, dueCards, tasks] = await Promise.all([
    getSessionProfile(),
    provider.getDueFlashcards(),
    provider.getTasks(),
  ]);

  return (
    <div className="flex min-h-screen">
      <Sidebar
        name={profile.displayName}
        summary={{
          streak: profile.streakCurrent,
          dueCards: dueCards.length,
          openTasks: tasks.filter((task) => task.status !== "done").length,
        }}
      />
      <div className="flex min-w-0 flex-1 flex-col">
        <Topbar profile={profile} />
        <main className="mx-auto w-full max-w-[1280px] flex-1 px-8 pb-10 pt-3">{children}</main>
      </div>
    </div>
  );
}
