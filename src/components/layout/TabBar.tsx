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
    { id: "home" as TabId, labelAr: "بوابة الطوارئ السريعة", labelFr: "Accueil d'Urgence", icon: <ShieldAlert className="h-4 w-4" /> },
    { id: "map" as TabId, labelAr: "المرصد والخريطة", labelFr: "Observatoire & Carte", icon: <Layers className="h-4 w-4" /> },
    { id: "radar" as TabId, labelAr: "رادار الإخلاء والرياح", labelFr: "Radar d'Évacuation", icon: <Compass className="h-4 w-4" /> },
    { id: "report" as TabId, labelAr: "إرسال بلاغ حريق", labelFr: "Signaler un incendie", icon: <AlertCircle className="h-4 w-4" /> },
    { id: "volunteer" as TabId, labelAr: "تسجيل متطوع", labelFr: "Devenir Volontaire", icon: <BadgeCheck className="h-4 w-4" /> },
    { id: "team" as TabId, labelAr: "فريقي الميداني", labelFr: "Mon Équipe Terrain", icon: <Users className="h-4 w-4" /> },
    { id: "guides" as TabId, labelAr: "دليل النجاة والوقاية", labelFr: "Guides de Survie", icon: <BookOpen className="h-4 w-4" /> },
    { id: "evac" as TabId, labelAr: "مسارات الإخلاء", labelFr: "Évacuation", icon: <Navigation className="h-4 w-4" /> },
    ...(privilegedTabVisible ? [
      { id: "command" as TabId, labelAr: "قيادة مركزية", labelFr: "Commandement Central", icon: <Crown className="h-4 w-4" /> },
      { id: "admin" as TabId, labelAr: "لوحة تحكم المشرف", labelFr: "Espace Admin", icon: <Shield className="h-4 w-4" /> },
    ] : []),
    ...(rosterVisible ? [{ id: "roster" as TabId, labelAr: "جدول المناوبة", labelFr: "Tableau de Garde", icon: <ClipboardList className="h-4 w-4" /> }] : []),
  ];

  return (
    <nav aria-label={isArabic ? "التنقل الرئيسي" : "Navigation principale"} className="lg:sticky z-[1000] border-b border-border-subtle bg-page px-3 py-2 md:px-8" style={{ top: "var(--header-height, 65px)" }} dir={isArabic ? "rtl" : "ltr"}>
      <Tabs value={activeTab} onValueChange={(value) => onSelectTab(value as TabId)} dir={isArabic ? "rtl" : "ltr"}>
        <TabsList aria-label={isArabic ? "التنقل الرئيسي" : "Navigation principale"} className="mx-auto grid w-full min-w-0 grid-cols-2 gap-1 rounded-none bg-transparent p-0 sm:grid-cols-3 lg:flex lg:flex-wrap lg:justify-center">
          {tabs.map((tab) => (
            <TabsTrigger key={tab.id} value={tab.id} id={`tab-trigger-${tab.id}`} aria-controls={`panel-${tab.id}`} className="flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-control border border-control-border px-2 py-2 text-xs font-semibold text-muted transition-colors hover:bg-hover hover:text-text data-[state=active]:border-phosphor data-[state=active]:bg-elevated data-[state=active]:text-phosphor lg:flex-none">
              {tab.icon}<span className="min-w-0 whitespace-normal break-words">{isArabic ? tab.labelAr : tab.labelFr}</span>
            </TabsTrigger>
          ))}
          {!privilegedTabVisible && <TabsTrigger value="admin" id="tab-trigger-admin" aria-controls="panel-admin" title={isArabic ? "تسجيل دخول المشرفين" : "Connexion administrateur"} className="flex min-h-11 min-w-0 items-center justify-center gap-2 rounded-control border border-control-border px-2 py-2 text-xs font-semibold text-muted transition-colors hover:bg-hover hover:text-text data-[state=active]:border-phosphor data-[state=active]:bg-elevated data-[state=active]:text-phosphor"><Shield className="h-4 w-4" /><span className="min-w-0 whitespace-normal break-words">{isArabic ? "دخول المشرف" : "Admin login"}</span></TabsTrigger>}
        </TabsList>
      </Tabs>
    </nav>
  );
}

export default memo(TabBar);
