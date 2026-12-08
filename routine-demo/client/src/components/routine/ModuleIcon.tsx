import React from 'react';
import {
  Activity,
  BookOpen,
  Briefcase,
  Compass,
  HandHeart,
  Heart,
  Leaf,
  Moon,
  Palette,
  Smile,
  Sparkles,
  Users,
  Wind,
} from 'lucide-react';
import type { ModuleKey } from '../../types/routine';

export const ModuleIcon: React.FC<{
  module: ModuleKey;
  className?: string;
}> = ({ module, className = 'w-4 h-4' }) => {
  switch (module) {
    case 'sleep':
      return <Moon className={className} strokeWidth={1.75} />;
    case 'work':
      return <Briefcase className={className} strokeWidth={1.75} />;
    case 'learn':
      return <BookOpen className={className} strokeWidth={1.75} />;
    case 'life':
      return <Leaf className={className} strokeWidth={1.75} />;
  }
};

export const LifeDimensionIcon: React.FC<{
  name: string;
  className?: string;
}> = ({ name, className = 'w-3.5 h-3.5' }) => {
  switch (name) {
    case 'Family':
      return <Heart className={className} strokeWidth={1.75} />;
    case 'Friends':
      return <Users className={className} strokeWidth={1.75} />;
    case 'Faith':
      return <Compass className={className} strokeWidth={1.75} />;
    case 'Health':
      return <Activity className={className} strokeWidth={1.75} />;
    case 'Hygiene':
      return <Sparkles className={className} strokeWidth={1.75} />;
    case 'Hobbies':
      return <Palette className={className} strokeWidth={1.75} />;
    case 'Soul':
      return <Wind className={className} strokeWidth={1.75} />;
    case 'Service':
      return <HandHeart className={className} strokeWidth={1.75} />;
    case 'Smile':
      return <Smile className={className} strokeWidth={1.75} />;
    default:
      return <Leaf className={className} strokeWidth={1.75} />;
  }
};
