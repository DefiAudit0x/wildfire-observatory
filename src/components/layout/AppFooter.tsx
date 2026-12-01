import { memo } from "react";

interface AppFooterProps {
  isArabic: boolean;
}

function AppFooter({ isArabic }: AppFooterProps) {
  return (
    <footer className="border-t border-border-subtle bg-page py-5 text-center text-sm text-subtle">
      <div className="max-w-7xl mx-auto px-4 space-y-1.5">
        <p>
          {isArabic
            ? "المرصد الجزائري لحرائق الغابات والكوارث - مبادرة تضامنية لتسريع الاستجابة ومشاركة البيانات بين المواطنين."
            : "Observatoire algérien des feux de forêt et des catastrophes - Initiative solidaire de réponse rapide."}
        </p>
        <p className="mt-2 text-xs font-semibold text-amber">
          {isArabic ? (
            <>
              الحقوق محفوظة لمبرمجي مجموعتنا <span className="font-bold text-amber">nova dz</span>. لو أردت الانضمام{" "}
              <a
                href="https://facebook.com/groups/1295962545580951/"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-11 inline-flex items-center underline hover:text-amber transition-colors font-extrabold"
              >
                اضغط هنا
              </a>
            </>
          ) : (
            <>
              Tous droits réservés aux développeurs de notre groupe <span className="font-bold text-amber">nova dz</span>. Pour nous rejoindre,{" "}
                  <a
                href="https://facebook.com/groups/1295962545580951/"
                target="_blank"
                rel="noopener noreferrer"
                className="min-h-11 inline-flex items-center underline hover:text-amber transition-colors font-extrabold"
              >
                cliquez ici
              </a>
            </>
          )}
        </p>
      </div>
    </footer>
  );
}

export default memo(AppFooter);
