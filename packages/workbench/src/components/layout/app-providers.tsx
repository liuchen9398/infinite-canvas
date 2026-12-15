import { type ReactNode } from "react";
import { QueryClient, QueryClientProvider } from "@tanstack/react-query";
import { TooltipProvider } from "@infinite-canvas/plugin-sdk/ui/tooltip";
import dayjs from "dayjs";
import "dayjs/locale/zh-cn";

import { ClientRootInit } from "@workbench/components/layout/client-root-init";
import { useApplyTheme } from "@workbench/components/layout/public-providers";
import { Toaster } from "@workbench/components/ui/sonner";

dayjs.locale("zh-cn");

const queryClient = new QueryClient({
    defaultOptions: {
        queries: {
            staleTime: 30_000,
            retry: false,
            refetchOnWindowFocus: false,
        },
    },
});

export function AppProviders({ children }: { children: ReactNode }) {
    useApplyTheme();

    return (
        <QueryClientProvider client={queryClient}>
            <TooltipProvider>
                <ClientRootInit>{children}</ClientRootInit>
                <Toaster />
            </TooltipProvider>
        </QueryClientProvider>
    );
}
