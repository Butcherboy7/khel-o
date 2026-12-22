'use client';

import { openNotificationLink } from '@/lib/openNotificationLink';
import { useState, useEffect, useCallback } from 'react';
import { useRouter } from 'next/navigation';
import { Bell, CheckCheck, Trash2, Ticket, Sparkles, AlertCircle, ArrowLeft, RefreshCw, X } from 'lucide-react';
import { CustomerShell } from '@/components/layout/CustomerShell';
import { Button, Badge, ErrorState, Skeleton } from '@/components/ui';
import { apiClient } from '@/lib/api/client';
import { useQuery, useMutation, useQueryClient } from '@tanstack/react-query';

interface NotificationItem {
  id: string;
  title: string;
  message: string;
  notificationType: 'booking_confirmed' | 'booking_reminder' | 'booking_cancelled' | 'payment_success' | 'payment_failed' | 'promotion' | 'system';
  isRead: boolean;
  link?: string;
  createdAt: string;
}

interface NotificationsResponse {
  items: NotificationItem[];
  total: number;
  unreadCount: number;
}

export default function NotificationsPage() {
  const router = useRouter();
  const queryClient = useQueryClient();
  
  const { data, isLoading, isError, error, refetch } = useQuery<NotificationsResponse>({
    queryKey: ['notifications'],
    queryFn: async () => {
      const response = await apiClient.get('/api/v1/notifications');
      return response.data;
    },
    staleTime: 5_000,
  });
  
  const markAllReadMutation = useMutation({
    mutationFn: async () => {
      await apiClient.post('/api/v1/notifications/mark-all-read');
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['unread-count'] });
    },
    onError: (err: Error) => {
      console.error('Failed to mark all as read:', err);
    }
  });
  
  const markAsReadMutation = useMutation({
    mutationFn: async (notificationId: string) => {
      await apiClient.post(`/api/v1/notifications/${notificationId}/read`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['unread-count'] });
    },
    onError: (err: Error) => {
      console.error('Failed to mark as read:', err);
    }
  });

  const deleteNotificationMutation = useMutation({
    mutationFn: async (notificationId: string) => {
      await apiClient.delete(`/api/v1/notifications/${notificationId}`);
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['unread-count'] });
    },
  });

  const clearAllMutation = useMutation({
    mutationFn: async () => {
      await apiClient.delete('/api/v1/notifications/clear-all');
    },
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['notifications'] });
      queryClient.invalidateQueries({ queryKey: ['unread-count'] });
    },
  });

  const handleNotificationClick = (n: NotificationItem) => {
    markAsReadMutation.mutate(n.id);
    if (n.link) {
      void openNotificationLink(router, n.link);
    }
  };
  
  const handleMarkAllAsRead = () => {
    markAllReadMutation.mutateAsync();
  };
  
  const notifications = data?.items || [];
  const unreadCount = data?.unreadCount || 0;

  return (
    <div className="max-w-4xl mx-auto pb-24">
      {/* Header */}
      <div className="sticky top-[var(--back-bar,0px)] z-10 bg-card/95 backdrop-blur-md border-b border-border/60 px-4 py-4">
        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-center gap-3">
            <button
              onClick={() => router.back()}
              aria-label="Go back"
              className="flex h-9 w-9 items-center justify-center rounded-full text-text-secondary hover:bg-surface hover:text-text-primary transition-colors"
            >
              <ArrowLeft className="h-5 w-5" />
            </button>
            <div className="flex items-center gap-2">
              <Bell className="h-5 w-5 text-primary" />
              <h1 className="font-heading text-h2 font-bold text-text-primary">Notifications</h1>
            </div>
          </div>
          
          {notifications.length > 0 && (
            <div className="flex flex-wrap items-center gap-1">
              <button
                onClick={() => refetch()}
                aria-label="Refresh notifications"
                className="flex items-center gap-1 text-caption text-text-secondary hover:text-text-primary transition-colors p-2 rounded-full hover:bg-surface"
              >
                <RefreshCw className="h-4 w-4" />
              </button>
              
              <button
                onClick={handleMarkAllAsRead}
                disabled={markAllReadMutation.isPending || unreadCount === 0}
                className="flex items-center gap-1 text-caption font-medium text-primary hover:text-primary/80 transition-colors px-3 py-2 rounded-full hover:bg-primary/10 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <CheckCheck className="h-4 w-4" />
                <span className="whitespace-nowrap">Mark all read</span>
              </button>

              <button
                onClick={() => clearAllMutation.mutate()}
                disabled={clearAllMutation.isPending}
                className="flex items-center gap-1 text-caption font-medium text-red-600 hover:text-red-500 transition-colors px-3 py-2 rounded-full hover:bg-red-500/10 disabled:opacity-50 disabled:cursor-not-allowed"
              >
                <Trash2 className="h-4 w-4" />
                <span className="whitespace-nowrap">Clear all</span>
              </button>
            </div>
          )}
        </div>
      </div>
      
      {/* Content */}
      <div className="px-4 py-4">
        {isLoading && (
          <div className="space-y-3">
            {[1, 2, 3, 4].map(i => (
              <div key={i} className="p-4 rounded-2xl bg-card border border-border/60">
                <div className="flex items-start gap-3">
                  <Skeleton className="h-9 w-9 rounded-xl" />
                  <div className="flex-1 space-y-2">
                    <Skeleton className="h-4 w-3/4" />
                    <Skeleton className="h-3 w-full" />
                    <Skeleton className="h-3 w-1/2" />
                  </div>
                </div>
              </div>
            ))}
          </div>
        )}
        
        {isError && (
          <ErrorState
            title="Unable to load notifications"
            message={error?.message || 'Failed to fetch notifications. Please check your connection.'}
            onRetry={() => refetch()}
          />
        )}
        
        {!isLoading && !isError && notifications.length === 0 && (
          <div className="flex flex-col items-center justify-center py-20 text-center">
            <Bell className="h-16 w-16 mb-4 opacity-30 text-primary" />
            <h2 className="font-heading text-h3 font-bold text-text-primary mb-2">All caught up!</h2>
            <p className="text-body text-text-secondary">No new notifications at this time.</p>
          </div>
        )}
        
        {!isLoading && !isError && notifications.length > 0 && (
          <div className="space-y-2">
            {unreadCount > 0 && (
              <div className="flex items-center justify-between mb-4">
                <Badge variant="primary" size="md">
                  {unreadCount} unread
                </Badge>
              </div>
            )}
            
            {notifications.map((n) => (
              <div
                key={n.id}
                onClick={() => handleNotificationClick(n)}
                className={`p-4 rounded-2xl transition-all cursor-pointer ${
                  n.isRead 
                    ? 'bg-card border border-border/60 hover:border-border' 
                    : 'bg-surface border-l-4 border-l-primary border border-border/80'
                }`}
              >
                <div className="flex items-start gap-3">
                  <div
                    className={`flex h-9 w-9 items-center justify-center rounded-xl flex-shrink-0 ${
                      n.notificationType.includes('booking')
                        ? 'bg-primary/10 text-primary'
                        : n.notificationType === 'promotion'
                        ? 'bg-accent/10 text-accent'
                        : 'bg-secondary/10 text-secondary'
                    }`}
                  >
                    {n.notificationType.includes('booking') ? (
                      <Ticket className="h-4 w-4" />
                    ) : n.notificationType === 'promotion' ? (
                      <Sparkles className="h-4 w-4" />
                    ) : (
                      <AlertCircle className="h-4 w-4" />
                    )}
                  </div>
                  
                  <div className="flex-1 min-w-0">
                    <div className="flex items-start justify-between gap-2 mb-1">
                      <h3 className="font-heading text-body font-semibold text-text-primary">
                        {n.title}
                      </h3>
                      {!n.isRead && (
                        <div className="h-2 w-2 rounded-full bg-primary flex-shrink-0 mt-1.5" />
                      )}
                    </div>
                    <p className="text-caption text-text-secondary mb-1 leading-relaxed">
                      {n.message}
                    </p>
                    <span className="text-overline text-text-secondary/70">
                      {new Date(n.createdAt).toLocaleDateString('en-US', {
                        month: 'short',
                        day: 'numeric',
                        hour: 'numeric',
                        minute: '2-digit'
                      })}
                    </span>
                  </div>

                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      deleteNotificationMutation.mutate(n.id);
                    }}
                    title="Dismiss"
                    aria-label="Dismiss notification"
                    className="flex h-8 w-8 items-center justify-center rounded-full text-text-secondary hover:bg-surface hover:text-red-600 transition-colors flex-shrink-0"
                  >
                    <X className="h-4 w-4" />
                  </button>
                </div>
              </div>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
