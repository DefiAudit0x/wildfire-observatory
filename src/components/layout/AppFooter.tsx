import { memo } from "react";

interface AppFooterProps {
  isArabic: boolean;
}

function AppFooter({ isArabic }: AppFooterProps) {
  return (
    <footer className="mt-12 border-t border-border-subtle bg-page/70 py-6 text-center text-xs text-subtle">
      <div className="max-w-7xl mx-auto px-4 space-y-1.5">
        <p>
          {isArabic
            ? "المرصد الجزائري لحرائق الغابات والكوارث - مبادرة تضامنية لتسريع الاستجابة ومشاركة البيانات بين المواطنين."
            : "Observatoire algérien des feux de forêt et des catastrophes - Initiative solidaire de réponse rapide."}
        </p>
        <p className="font-mono text-[10px] text-subtle">
          {isArabic
            ? "مدعوم بنموذج الذكاء الاصطناعي وبوابة ناسا للأقمار الصناعية (NASA FIRMS) © 2026."
            : "Propulsé par Gemini AI et la passerelle NASA FIRMS © 2026."}
        </p>
        <p className="mt-2 text-[11px] font-semibold text-amber-400">
          {isArabic ? (
            <>
              الحقوق محفوظة لمبرمجي مجموعتنا <span className="font-bold text-amber-400">nova dz</span>. لو أردت الانضمام{" "}
              <a
                href="https://facebook.com/groups/1295962545580951/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-amber-300 transition-colors font-extrabold"
              >
                اضغط هنا
              </a>
            </>
          ) : (
            <>
              Tous droits réservés aux développeurs de notre groupe <span className="font-bold text-amber-400">nova dz</span>. Pour nous rejoindre,{" "}
              <a
                href="https://facebook.com/groups/1295962545580951/"
                target="_blank"
                rel="noopener noreferrer"
                className="underline hover:text-amber-300 transition-colors font-extrabold"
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
