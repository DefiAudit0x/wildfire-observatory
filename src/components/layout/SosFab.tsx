import { memo } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "../ui/Button";

interface SosFabProps {
  isArabic: boolean;
  onTrigger: () => void;
}

function SosFab({ isArabic, onTrigger }: SosFabProps) {
  return (
    <Button
      onClick={onTrigger}
      type="button"
      aria-label={isArabic ? "أنا محاصر — نداء استغاثة" : "Je suis bloqué — SOS"}
      variant="primary"
      size="icon"
      iconOnly
      className="fixed bottom-6 end-6 z-[1500] size-16 rounded-full border-red-400/30 bg-gradient-to-br from-red-600 to-red-700 p-0 text-white shadow-[0_8px_32px_rgba(220,38,38,0.5)] transition-all duration-300 hover:scale-110 hover:from-red-500 hover:to-red-600 active:scale-95 group"
    >
      <div className="relative flex items-center justify-center">
        <AlertTriangle className="h-7 w-7 animate-pulse group-hover:animate-none" />
        <span className="absolute -top-1 -right-1 w-3 h-3 bg-white rounded-full animate-ping" />
      </div>
      <span className="absolute -bottom-8 left-1/2 -translate-x-1/2 text-[9px] font-black text-red-400 whitespace-nowrap opacity-100 sm:opacity-0 sm:group-hover:opacity-100 transition-opacity">
        {isArabic ? "أنا محاصر (SOS)" : "Je suis bloqué (SOS)"}
      </span>
    </Button>
  );
}

export default memo(SosFab);
