import { getTranslations } from "next-intl/server";

import PageHeader from "@/components/ui/page-header";
import TutorChat from "@/components/tutor/tutor-chat";
import { getSessionProvider } from "@/lib/session-profile";

export default async function TutorPage() {
  const provider = getSessionProvider();
  const [courses, conversations, t] = await Promise.all([
    provider.getCourses(),
    provider.getTutorConversations(),
    getTranslations("tutor"),
  ]);

  return (
    <div>
      <PageHeader title={t("title")} subtitle={t("subtitle")} />
      <TutorChat
        courses={courses.map((course) => ({ id: course.id, name: course.name }))}
        conversations={conversations}
      />
    </div>
  );
}
