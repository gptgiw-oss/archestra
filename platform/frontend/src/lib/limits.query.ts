import { archestraApiSdk, type archestraApiTypes } from "@shared";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { useEffect, useRef } from "react";
import { toast } from "sonner";

const { getLimits, createLimit, getLimit, updateLimit, deleteLimit } =
  archestraApiSdk;

type LimitsQuery = NonNullable<archestraApiTypes.GetLimitsData["query"]>;
type LimitsParams = Partial<LimitsQuery>;
type UpdateLimitParams = archestraApiTypes.UpdateLimitData["path"] &
  Partial<archestraApiTypes.UpdateLimitData["body"]>;
type DeleteLimitParams = archestraApiTypes.DeleteLimitData["path"];

export function useLimits(params?: LimitsParams) {
  return useQuery({
    queryKey: ["limits", params],
    queryFn: async () => {
      const response = await getLimits({
        query: params
          ? {
              ...(params.entityType && { entityType: params.entityType }),
              ...(params.entityId && { entityId: params.entityId }),
              ...(params.limitType && { limitType: params.limitType }),
            }
          : undefined,
      });
      return response.data ?? [];
    },
    // Automatically refetch every 5 seconds to keep usage data fresh
    refetchInterval: 5000,
    // Refetch when window regains focus
    refetchOnWindowFocus: true,
  });
}

export function useLimit(id: string) {
  return useQuery({
    queryKey: ["limits", id],
    queryFn: async () => {
      const response = await getLimit({ path: { id } });
      return response.data;
    },
    enabled: !!id,
  });
}

export function useCreateLimit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async (data: archestraApiTypes.CreateLimitData["body"]) => {
      const response = await createLimit({ body: data });
      return response.data;
    },
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ["limits"] });
      toast.success("Limit created successfully");
    },
    onError: (error) => {
      console.error("Create limit error:", error);
      toast.error("Failed to create limit");
    },
  });
}

export function useUpdateLimit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id, ...data }: UpdateLimitParams) => {
      const response = await updateLimit({
        path: { id },
        body: data,
      });
      return response.data;
    },
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({ queryKey: ["limits"] });
      await queryClient.invalidateQueries({
        queryKey: ["limits", variables.id],
      });
      toast.success("Limit updated successfully");
    },
    onError: (error) => {
      console.error("Update limit error:", error);
      toast.error("Failed to update limit");
    },
  });
}

export function useDeleteLimit() {
  const queryClient = useQueryClient();
  return useMutation({
    mutationFn: async ({ id }: DeleteLimitParams) => {
      const response = await deleteLimit({ path: { id } });
      return response.data;
    },
    onSuccess: async (_, variables) => {
      await queryClient.invalidateQueries({ queryKey: ["limits"] });
      queryClient.removeQueries({ queryKey: ["limits", variables.id] });
      toast.success("Limit deleted successfully");
    },
    onError: (error) => {
      console.error("Delete limit error:", error);
      toast.error("Failed to delete limit");
    },
  });
}

type LimitData = archestraApiTypes.GetLimitsResponses["200"][number];

/**
 * Shows toast notifications when limit usage crosses warning thresholds.
 * Tracks per-limit alert state so each threshold fires only once per cycle.
 */
export function useLimitUsageAlerts() {
  const { data: limits = [] } = useLimits();
  const alertedRef = useRef<Map<string, Set<string>>>(new Map());

  useEffect(() => {
    for (const limit of limits) {
      if (limit.limitType !== "token_cost") continue;
      const actualUsage = (limit.modelUsage ?? []).reduce(
        (sum, usage) => sum + usage.cost,
        0,
      );
      const limitValue = limit.limitValue;
      if (limitValue <= 0) continue;
      const pct = (actualUsage / limitValue) * 100;

      const entityLabel =
        limit.entityType === "organization"
          ? "Organization"
          : limit.entityId;

      const limitKey = limit.id;
      const alerted = alertedRef.current.get(limitKey) ?? new Set();

      if (pct >= 100 && !alerted.has("100")) {
        toast.error(`Limit exceeded for ${entityLabel}`, {
          description: `${pct.toFixed(0)}% usage — requests will be rejected until reset.`,
          id: `limit-${limitKey}-100`,
        });
        alerted.add("100");
      } else if (pct >= 90 && pct < 100 && !alerted.has("90")) {
        toast.error(`Limit nearly exceeded for ${entityLabel}`, {
          description: `${pct.toFixed(1)}% of budget consumed.`,
          id: `limit-${limitKey}-90`,
        });
        alerted.add("90");
      } else if (pct >= 75 && pct < 90 && !alerted.has("75")) {
        toast.warning(`Limit warning for ${entityLabel}`, {
          description: `${pct.toFixed(1)}% of budget consumed.`,
          id: `limit-${limitKey}-75`,
        });
        alerted.add("75");
      }

      // Reset alerts if usage drops below threshold (e.g. after reset)
      if (pct < 75) {
        alertedRef.current.delete(limitKey);
      } else {
        alertedRef.current.set(limitKey, alerted);
      }
    }
  }, [limits]);
}
