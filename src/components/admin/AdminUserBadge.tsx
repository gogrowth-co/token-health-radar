import { Badge } from '@/components/ui/badge';
import { Crown, Ban } from 'lucide-react';

interface AdminUserBadgeProps {
  status: string;
}

export default function AdminUserBadge({ status }: AdminUserBadgeProps) {
  switch (status) {
    case 'admin':
      return (
        <Badge className="bg-primary/10 text-primary ">
          <Crown className="w-3 h-3 mr-1" />
          Admin
        </Badge>
      );
    case 'active':
      return (
        <Badge className="bg-success/10 text-success ">
          Active
        </Badge>
      );
    case 'banned':
      return (
        <Badge className="bg-danger/10 text-danger ">
          <Ban className="w-3 h-3 mr-1" />
          Banned
        </Badge>
      );
    default:
      return <Badge variant="secondary">Unknown</Badge>;
  }
}