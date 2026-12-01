import { memo } from "react";
import { AlertTriangle } from "lucide-react";
import { Button } from "../ui/Button";

interface SosFabProps {
  isArabic: boolean;
  onTrigger: () => void;
}

function SosFab({ isArabic, onTrigger }: SosFabProps) {
  return (
    <div className="flex w-full justify-end bg-page px-4 pb-4 md:px-8"><Button
      onClick={onTrigger}
      type="button"
      aria-label={isArabic ? "أنا محاصر - نداء استغاثة" : "Je suis bloqué - SOS"}
      variant="destructive"
      size="lg"
      className="min-h-14 rounded-control border-danger bg-danger px-5 text-on-danger transition-colors hover:bg-danger active:bg-danger"
    >
      <AlertTriangle className="h-6 w-6" aria-hidden="true" />
      <span>{isArabic ? "أنا محاصر (SOS)" : "Je suis bloqué (SOS)"}</span>
    </Button></div>
  );
}

export default memo(SosFab);
