'use client'

import { useState } from 'react'
import { Button } from '@/components/ui/button'
import {
  Popover,
  PopoverContent,
  PopoverTrigger,
} from '@/components/ui/popover'
import { Calendar } from '@/components/ui/calendar'
import { startOfWeek, startOfMonth, subDays, format } from 'date-fns'
import { es } from 'date-fns/locale'
import { CalendarDays } from 'lucide-react'

interface DateRangeFilterProps {
  value: { from: Date; to: Date } | null
  onChange: (range: { from: Date; to: Date } | null) => void
}

type Preset = 'todo' | 'semana' | 'mes' | '30dias' | 'personalizado'

function getActivePreset(value: { from: Date; to: Date } | null): Preset {
  if (!value) return 'todo'

  const now = new Date()
  const today = new Date(now.getFullYear(), now.getMonth(), now.getDate())
  const from = new Date(
    value.from.getFullYear(),
    value.from.getMonth(),
    value.from.getDate()
  )
  const to = new Date(
    value.to.getFullYear(),
    value.to.getMonth(),
    value.to.getDate()
  )

  const weekStart = startOfWeek(now, { weekStartsOn: 1 })
  if (from.getTime() === weekStart.getTime() && to.getTime() === today.getTime()) {
    return 'semana'
  }

  const monthStart = startOfMonth(now)
  if (from.getTime() === monthStart.getTime() && to.getTime() === today.getTime()) {
    return 'mes'
  }

  const thirtyAgo = subDays(now, 30)
  const thirtyAgoDay = new Date(
    thirtyAgo.getFullYear(),
    thirtyAgo.getMonth(),
    thirtyAgo.getDate()
  )
  if (from.getTime() === thirtyAgoDay.getTime() && to.getTime() === today.getTime()) {
    return '30dias'
  }

  return 'personalizado'
}

export function DateRangeFilter({ value, onChange }: DateRangeFilterProps) {
  const [customOpen, setCustomOpen] = useState(false)
  const [customFrom, setCustomFrom] = useState<Date | undefined>(
    value?.from ?? undefined
  )
  const [customTo, setCustomTo] = useState<Date | undefined>(
    value?.to ?? undefined
  )

  const activePreset = getActivePreset(value)

  function handlePreset(preset: Preset) {
    const now = new Date()
    switch (preset) {
      case 'todo':
        onChange(null)
        break
      case 'semana':
        onChange({ from: startOfWeek(now, { weekStartsOn: 1 }), to: now })
        break
      case 'mes':
        onChange({ from: startOfMonth(now), to: now })
        break
      case '30dias':
        onChange({ from: subDays(now, 30), to: now })
        break
    }
  }

  function handleCustomFromSelect(date: Date | undefined) {
    setCustomFrom(date)
    if (date && customTo) {
      onChange({ from: date, to: customTo })
    }
  }

  function handleCustomToSelect(date: Date | undefined) {
    setCustomTo(date)
    if (customFrom && date) {
      onChange({ from: customFrom, to: date })
    }
  }

  const formattedRange = value
    ? `${format(value.from, 'd MMM', { locale: es })} – ${format(value.to, 'd MMM', { locale: es })}`
    : null

  return (
    <div className="flex items-center gap-2 flex-wrap">
      <Button
        size="sm"
        variant={activePreset === 'todo' ? 'default' : 'outline'}
        className="text-xs"
        onClick={() => handlePreset('todo')}
      >
        Todo
      </Button>
      <Button
        size="sm"
        variant={activePreset === 'semana' ? 'default' : 'outline'}
        className="text-xs"
        onClick={() => handlePreset('semana')}
      >
        Esta semana
      </Button>
      <Button
        size="sm"
        variant={activePreset === 'mes' ? 'default' : 'outline'}
        className="text-xs"
        onClick={() => handlePreset('mes')}
      >
        Este mes
      </Button>
      <Button
        size="sm"
        variant={activePreset === '30dias' ? 'default' : 'outline'}
        className="text-xs"
        onClick={() => handlePreset('30dias')}
      >
        Últimos 30 días
      </Button>

      <Popover open={customOpen} onOpenChange={setCustomOpen}>
        <PopoverTrigger asChild>
          <Button
            size="sm"
            variant={activePreset === 'personalizado' ? 'default' : 'outline'}
            className="text-xs gap-1.5"
          >
            <CalendarDays className="h-3.5 w-3.5" />
            Personalizado
          </Button>
        </PopoverTrigger>
        <PopoverContent className="w-auto p-4 rounded-xl" align="start">
          <div className="flex gap-4">
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Desde</p>
              <Calendar
                mode="single"
                selected={customFrom}
                onSelect={handleCustomFromSelect}
                locale={es}
                disabled={(date) =>
                  customTo ? date > customTo : false
                }
              />
            </div>
            <div className="space-y-2">
              <p className="text-xs font-medium text-muted-foreground">Hasta</p>
              <Calendar
                mode="single"
                selected={customTo}
                onSelect={handleCustomToSelect}
                locale={es}
                disabled={(date) =>
                  customFrom ? date < customFrom : false
                }
              />
            </div>
          </div>
        </PopoverContent>
      </Popover>

      {formattedRange && (
        <span className="text-xs text-muted-foreground ml-1">
          {formattedRange}
        </span>
      )}
    </div>
  )
}
