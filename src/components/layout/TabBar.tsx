import { memo } from "react";
import { ShieldAlert, Layers, Compass, AlertCircle, BadgeCheck, BookOpen, Navigation, Crown, Shield, ClipboardList, Users } from "lucide-react";
import { TabId } from "../../types";
import { Tabs, TabsList, TabsTrigger } from "../ui/Tabs";

interface TabBarProps {
  isArabic: boolean;
  activeTab: TabId;
  privilegedTabVisible: boolean;
  rosterVisible: boolean;
  onSelectTab: (tab: TabId) => void;
}

function TabBar({ isArabic, activeTab, privilegedTabVisible, rosterVisible, onSelectTab }: TabBarProps) {
  const tabs = [
    { id: "home" as TabId, labelAr: "بوابة الطوارئ السريعة", labelFr: "Accueil d'Urgence", icon: <ShieldAlert className="h-4 w-4 text-red-500 animate-pulse" /> },
    { id: "map" as TabId, labelAr: "المرصد والخريطة", labelFr: "Observatoire & Carte", icon: <Layers className="h-4 w-4" /> },
    { id: "radar" as TabId, labelAr: "رادار الإخلاء والرياح", labelFr: "Radar d'Évacuation", icon: <Compass className="h-4 w-4 text-emerald-400" /> },
    { id: "report" as TabId, labelAr: "إرسال بلاغ حريق", labelFr: "Signaler un incendie", icon: <AlertCircle className="h-4 w-4 text-red-400" /> },
    { id: "volunteer" as TabId, labelAr: "تسجيل متطوع", labelFr: "Devenir Volontaire", icon: <BadgeCheck className="h-4 w-4 text-emerald-400" /> },
    { id: "team" as TabId, labelAr: "فريقي الميداني", labelFr: "Mon Équipe Terrain", icon: <Users className="h-4 w-4 text-emerald-300" /> },
    // v1.0.4: the AI copilot tab was REMOVED (owner decision) — an emergency
    // UI should lead with tools that act, not a chat box; the server route
    // stays for future programmatic use.
    { id: "guides" as TabId, labelAr: "دليل النجاة والوقاية", labelFr: "Guides de Survie", icon: <BookOpen className="h-4 w-4 text-sky-400" /> },
    { id: "evac" as TabId, labelAr: "مسارات الإخلاء", labelFr: "Évacuation", icon: <Navigation className="h-4 w-4 text-sky-400" /> },
    ...(privilegedTabVisible
      ? [
          { id: "command" as TabId, labelAr: "قيادة مركزية", labelFr: "Commandement Central", icon: <Crown className="h-4 w-4 text-amber-400 animate-pulse" /> },
          { id: "admin" as TabId, labelAr: "لوحة تحكم المشرف", labelFr: "Espace Admin", icon: <Shield className="h-4 w-4 text-emerald-400 animate-pulse" /> },
        ]
      : []),
    ...(rosterVisible
      ? [
          { id: "roster" as TabId, labelAr: "جدول المناوبة", labelFr: "Tableau de Garde", icon: <ClipboardList className="h-4 w-4 text-sky-400" /> },
        ]
      : []),
  ];

  return (
    <nav aria-label={isArabic ? "التنقل الرئيسي" : "Navigation principale"} className="sticky z-[1000] border-b border-border-subtle bg-page/95 px-4 py-2 shadow-sm backdrop-blur-md" style={{ top: "var(--header-height, 65px)" }} dir={isArabic ? "rtl" : "ltr"}>
      {/* App owns screen mounting; MainContent wires each trigger to its matching panel. */}
      <Tabs className="overflow-x-auto" value={activeTab} onValueChange={(value) => onSelectTab(value as TabId)} dir={isArabic ? "rtl" : "ltr"}>
        <TabsList aria-label={isArabic ? "التنقل الرئيسي" : "Navigation principale"} className="mx-auto flex w-max min-w-full flex-nowrap justify-center gap-1.5 rounded-none bg-transparent p-0">
          {tabs.map((tab) => (
            <TabsTrigger
              key={tab.id}
              value={tab.id}
              id={`tab-trigger-${tab.id}`}
              aria-controls={`panel-${tab.id}`}
              className="flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-control px-3.5 py-2 text-xs font-black text-muted transition-all data-[state=active]:scale-[1.02] data-[state=active]:bg-danger data-[state=active]:text-on-danger data-[state=active]:shadow-[0_0_15px_rgba(220,38,38,0.4)] hover:bg-white/5 hover:text-foreground"
            >
              {tab.icon}
              <span>{isArabic ? tab.labelAr : tab.labelFr}</span>
            </TabsTrigger>
          ))}
          {!privilegedTabVisible && (
            <TabsTrigger
              value="admin"
              id="tab-trigger-admin"
              aria-controls="panel-admin"
              title={isArabic ? "تسجيل دخول المشرفين" : "Connexion administrateur"}
              className="flex min-h-10 shrink-0 items-center gap-2 whitespace-nowrap rounded-control px-3 py-2 text-xs font-black text-subtle transition-colors hover:bg-white/5 hover:text-foreground data-[state=active]:bg-danger data-[state=active]:text-on-danger"
            >
              <Shield className="h-4 w-4" />
              <span>{isArabic ? "دخول المشرف" : "Admin login"}</span>
            </TabsTrigger>
          )}
        </TabsList>
      </Tabs>
    </nav>
  );
}

export default memo(TabBar);
