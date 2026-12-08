import { AlertCircle, AlertTriangle, CheckCircle2, Info, X } from 'lucide-react';
import { useWorkbenchStore, type ToastAction, type ToastTone } from '@renderer/stores/workbenchStore';

const TONE_STYLES: Record<
  ToastTone,
  { icon: typeof Info; iconClass: string; borderClass: string }
> = {
  info: {
    icon: Info,
    iconClass: 'text-indigo-500',
    borderClass: 'border-slate-200'
  },
  success: {
    icon: CheckCircle2,
    iconClass: 'text-emerald-500',
    borderClass: 'border-emerald-200/80'
  },
  warning: {
    icon: AlertTriangle,
    iconClass: 'text-amber-500',
    borderClass: 'border-amber-200/90'
  },
  error: {
    icon: AlertCircle,
    iconClass: 'text-rose-500',
    borderClass: 'border-rose-200/90'
  }
};

function getActionClass(variant: ToastAction['variant']): string {
  switch (variant) {
    case 'primary':
      return 'bg-indigo-600 text-white hover:bg-indigo-700';
    case 'danger':
      return 'border border-rose-200 bg-rose-50 text-rose-700 hover:bg-rose-100';
    case 'chip':
      return 'border border-indigo-200/90 bg-indigo-50/80 text-indigo-700 hover:bg-indigo-100';
    case 'secondary':
    default:
      return 'border border-slate-200 bg-white text-slate-700 hover:bg-slate-50';
  }
}

export function ToastStack() {
  const toasts = useWorkbenchStore((s) => s.toasts);
  const dismissToast = useWorkbenchStore((s) => s.dismissToast);

  if (toasts.length === 0) return null;

  return (
    <div className="pointer-events-none fixed right-5 bottom-5 z-50 flex w-full max-w-sm flex-col gap-2.5">
      {toasts.map((toast) => {
        const style = TONE_STYLES[toast.tone];
        const Icon = style.icon;

        return (
          <div
            key={toast.id}
            className={`wb-toast-enter pointer-events-auto rounded-2xl border bg-white/95 p-3.5 shadow-[0_12px_32px_rgba(15,23,42,0.12)] backdrop-blur-sm ${style.borderClass}`}
          >
            <div className="flex items-start gap-2.5">
              <Icon className={`mt-0.5 h-4 w-4 shrink-0 ${style.iconClass}`} />
              <div className="min-w-0 flex-1">
                <div className="text-xs font-semibold text-slate-900">{toast.title}</div>
                {toast.description && (
                  <p className="mt-0.5 text-[11px] leading-relaxed text-slate-500">
                    {toast.description}
                  </p>
                )}

                {toast.actions && toast.actions.length > 0 && (
                  <div className="mt-2.5 flex flex-wrap items-center gap-1.5">
                    {toast.actions.map((action) => (
                      <button
                        key={action.label}
                        type="button"
                        onClick={() => void action.onClick()}
                        className={`rounded-lg px-2.5 py-1 text-[11px] font-medium transition ${getActionClass(action.variant)}`}
                      >
                        {action.label}
                      </button>
                    ))}
                  </div>
                )}
              </div>

              <button
                type="button"
                onClick={() => dismissToast(toast.id)}
                className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-md text-slate-400 transition hover:bg-slate-100 hover:text-slate-700"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            </div>
          </div>
        );
      })}
    </div>
  );
}
