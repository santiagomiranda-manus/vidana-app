import type { SurveyQuestion } from './types';

export interface SurveyTemplate {
  id: string;
  name: string;
  description: string;
  icon: string; // emoji
  questionIds: string[];
}

export const SURVEY_TEMPLATES: SurveyTemplate[] = [
  {
    id: 'pulso_rapido',
    name: 'Pulso Rápido',
    description: '5 preguntas esenciales para una medición rápida',
    icon: '⚡',
    questionIds: ['food_quality', 'menu_variety', 'service_speed', 'recommend', 'open_text'],
  },
  {
    id: 'revision_mensual',
    name: 'Revisión Mensual',
    description: 'Evaluación completa con 8 preguntas',
    icon: '📊',
    questionIds: [
      'food_quality',
      'menu_variety',
      'portion_size',
      'service_speed',
      'presentation',
      'cleanliness',
      'recommend',
      'open_text',
    ],
  },
  {
    id: 'comedor_ejecutivo',
    name: 'Comedor Ejecutivo',
    description: 'Encuesta especializada para comedores ejecutivos',
    icon: '🍽️',
    questionIds: [
      'uso_actual',
      'frecuencia_esperada',
      'percepcion_precio',
      'precio_ideal',
      'calidad_sabor',
      'calidad_presentacion',
      'calidad_variedad',
      'calidad_porciones',
      'calidad_servicio',
      'calidad_tiempo',
      'calidad_ambiente',
      'valor_percibido',
      'drivers_decision',
      'barreras',
      'nps_comedor',
      'feedback_mejoras',
      'feedback_deseos',
    ],
  },
  {
    id: 'nuevo_menu',
    name: 'Nuevo Menú',
    description: 'Feedback después de un cambio de menú',
    icon: '🆕',
    questionIds: [
      'food_quality',
      'menu_variety',
      'calidad_sabor',
      'calidad_presentacion',
      'calidad_variedad',
      'calidad_porciones',
      'nps_comedor',
      'feedback_mejoras',
    ],
  },
];
