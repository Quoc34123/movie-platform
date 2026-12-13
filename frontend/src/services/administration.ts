export interface AdminUser { id: string; email: string; role: 'ADMIN' | 'VIEWER'; name: string | null; emailVerified: boolean; createdAt: string }
export interface AdminUserDetail extends AdminUser { profiles: { id: string; name: string }[]; recentActivity: { event: string; createdAt: string }[] }
export interface AdminUserQuery { limit?: number; before?: string; q?: string; role?: string; verified?: string }
export interface AdminUserPage { items: AdminUser[]; nextCursor: string | null }
export interface GenreUsage { id: string; name: string; associatedContentCount: number }
