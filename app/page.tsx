'use client'

import React, { useState, useCallback, useRef, useMemo } from 'react'
import { callAIAgent, uploadFiles } from '@/lib/aiAgent'
import type { AIAgentResponse, ArtifactFile } from '@/lib/aiAgent'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Badge } from '@/components/ui/badge'
import { Progress } from '@/components/ui/progress'
import { Skeleton } from '@/components/ui/skeleton'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ScrollArea } from '@/components/ui/scroll-area'
import { Separator } from '@/components/ui/separator'
import { Checkbox } from '@/components/ui/checkbox'
import { Label } from '@/components/ui/label'
import { Switch } from '@/components/ui/switch'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'
import { FiUpload, FiDownload, FiCheck, FiAlertTriangle, FiAlertCircle, FiInfo, FiRefreshCw, FiTrash2, FiFile, FiX } from 'react-icons/fi'
import { cn } from '@/lib/utils'

const AGENT_ID = '6999965483d9dff0252dd8f8'

// ---------- Types ----------

interface DataSummary {
  total_rows: number
  rows_cleaned: number
  rows_flagged: number
  rows_removed: number
}

interface DataError {
  row_number: number
  column: string
  issue: string
  severity: string
  action_taken: string
}

interface AgentResult {
  summary: DataSummary
  errors: DataError[]
  clean_data: Record<string, unknown>[]
  column_headers: string[]
  columns_modified: string[]
}

// ---------- Sample data ----------

const SAMPLE_SUMMARY: DataSummary = {
  total_rows: 1250,
  rows_cleaned: 847,
  rows_flagged: 156,
  rows_removed: 23,
}

const SAMPLE_ERRORS: DataError[] = [
  { row_number: 12, column: 'email', issue: 'Invalid email format: missing @ symbol', severity: 'critical', action_taken: 'Row flagged for manual review' },
  { row_number: 45, column: 'date_of_birth', issue: 'Date format inconsistency: MM-DD-YYYY instead of ISO 8601', severity: 'warning', action_taken: 'Auto-corrected to 1994-07-15' },
  { row_number: 78, column: 'phone_number', issue: 'Non-numeric characters found in phone field', severity: 'warning', action_taken: 'Stripped non-numeric characters' },
  { row_number: 103, column: 'full_name', issue: 'Leading/trailing whitespace detected', severity: 'info', action_taken: 'Trimmed whitespace' },
  { row_number: 204, column: 'salary', issue: 'Negative value in salary field', severity: 'critical', action_taken: 'Row flagged for manual review' },
  { row_number: 310, column: 'department', issue: 'Case inconsistency: "engineering" vs "Engineering"', severity: 'info', action_taken: 'Standardized to title case' },
  { row_number: 412, column: 'email', issue: 'Duplicate email address found', severity: 'warning', action_taken: 'Row flagged for deduplication' },
  { row_number: 560, column: 'zip_code', issue: 'Invalid zip code length (3 digits)', severity: 'critical', action_taken: 'Row removed from clean dataset' },
]

const SAMPLE_HEADERS = ['id', 'full_name', 'email', 'phone_number', 'date_of_birth', 'department', 'salary', 'zip_code']

const SAMPLE_CLEAN_DATA = [
  { id: 1, full_name: 'Alice Johnson', email: 'alice@company.com', phone_number: '5551234567', date_of_birth: '1990-03-14', department: 'Engineering', salary: 95000, zip_code: '94102' },
  { id: 2, full_name: 'Bob Smith', email: 'bob.smith@company.com', phone_number: '5559876543', date_of_birth: '1985-11-22', department: 'Marketing', salary: 78000, zip_code: '10001' },
  { id: 3, full_name: 'Carol Williams', email: 'carol.w@company.com', phone_number: '5554567890', date_of_birth: '1992-06-08', department: 'Sales', salary: 82000, zip_code: '60601' },
  { id: 4, full_name: 'David Brown', email: 'david.b@company.com', phone_number: '5551112233', date_of_birth: '1988-01-30', department: 'Engineering', salary: 102000, zip_code: '98101' },
  { id: 5, full_name: 'Eva Martinez', email: 'eva.m@company.com', phone_number: '5553334455', date_of_birth: '1995-09-17', department: 'Human Resources', salary: 71000, zip_code: '30301' },
]

const SAMPLE_COLUMNS_MODIFIED = ['full_name', 'date_of_birth', 'phone_number', 'department']

// ---------- CSV parser ----------

function parseCSV(text: string): { headers: string[]; rows: string[][] } {
  const lines = text.split('\n').filter(line => line.trim())
  if (lines.length === 0) return { headers: [], rows: [] }
  const headers = lines[0].split(',').map(h => h.trim().replace(/^"|"$/g, ''))
  const rows = lines.slice(1).map(line => {
    const values: string[] = []
    let current = ''
    let inQuotes = false
    for (const char of line) {
      if (char === '"') {
        inQuotes = !inQuotes
      } else if (char === ',' && !inQuotes) {
        values.push(current.trim())
        current = ''
      } else {
        current += char
      }
    }
    values.push(current.trim())
    return values
  })
  return { headers, rows }
}

// ---------- Markdown renderer ----------

function formatInline(text: string) {
  const parts = text.split(/\*\*(.*?)\*\*/g)
  if (parts.length === 1) return text
  return parts.map((part, i) =>
    i % 2 === 1 ? (
      <strong key={i} className="font-semibold">
        {part}
      </strong>
    ) : (
      part
    )
  )
}

function renderMarkdown(text: string) {
  if (!text) return null
  return (
    <div className="space-y-2">
      {text.split('\n').map((line, i) => {
        if (line.startsWith('### '))
          return <h4 key={i} className="font-semibold text-sm mt-3 mb-1">{line.slice(4)}</h4>
        if (line.startsWith('## '))
          return <h3 key={i} className="font-semibold text-base mt-3 mb-1">{line.slice(3)}</h3>
        if (line.startsWith('# '))
          return <h2 key={i} className="font-bold text-lg mt-4 mb-2">{line.slice(2)}</h2>
        if (line.startsWith('- ') || line.startsWith('* '))
          return <li key={i} className="ml-4 list-disc text-sm">{formatInline(line.slice(2))}</li>
        if (/^\d+\.\s/.test(line))
          return <li key={i} className="ml-4 list-decimal text-sm">{formatInline(line.replace(/^\d+\.\s/, ''))}</li>
        if (!line.trim()) return <div key={i} className="h-1" />
        return <p key={i} className="text-sm">{formatInline(line)}</p>
      })}
    </div>
  )
}

// ---------- Error Boundary ----------

class ErrorBoundary extends React.Component<
  { children: React.ReactNode },
  { hasError: boolean; error: string }
> {
  constructor(props: { children: React.ReactNode }) {
    super(props)
    this.state = { hasError: false, error: '' }
  }
  static getDerivedStateFromError(error: Error) {
    return { hasError: true, error: error.message }
  }
  render() {
    if (this.state.hasError) {
      return (
        <div className="min-h-screen flex items-center justify-center bg-background text-foreground">
          <div className="text-center p-8 max-w-md">
            <h2 className="text-xl font-semibold mb-2">Something went wrong</h2>
            <p className="text-muted-foreground mb-4 text-sm">{this.state.error}</p>
            <button
              onClick={() => this.setState({ hasError: false, error: '' })}
              className="px-4 py-2 bg-primary text-primary-foreground rounded-md text-sm"
            >
              Try again
            </button>
          </div>
        </div>
      )
    }
    return this.props.children
  }
}

// ---------- Sub-components ----------

function SeverityBadge({ severity }: { severity: string }) {
  const s = severity?.toLowerCase() ?? ''
  if (s === 'critical') return <Badge variant="destructive" className="text-xs">Critical</Badge>
  if (s === 'warning') return <Badge className="text-xs bg-amber-100 text-amber-800 border-amber-300 hover:bg-amber-100">Warning</Badge>
  return <Badge variant="secondary" className="text-xs bg-sky-100 text-sky-800 border-sky-300 hover:bg-sky-100">Info</Badge>
}

function SeverityIcon({ severity }: { severity: string }) {
  const s = severity?.toLowerCase() ?? ''
  if (s === 'critical') return <FiAlertCircle className="h-4 w-4 text-destructive flex-shrink-0" />
  if (s === 'warning') return <FiAlertTriangle className="h-4 w-4 text-amber-600 flex-shrink-0" />
  return <FiInfo className="h-4 w-4 text-sky-600 flex-shrink-0" />
}

function StatCard({ title, value, total, icon, color }: { title: string; value: number; total: number; icon: React.ReactNode; color: string }) {
  const pct = total > 0 ? Math.round((value / total) * 100) : 0
  return (
    <Card className="glass-card overflow-hidden">
      <CardContent className="p-5">
        <div className="flex items-start justify-between mb-3">
          <div className={cn('p-2 rounded-lg', color)}>
            {icon}
          </div>
          <Badge variant="outline" className="text-xs font-mono">{pct}%</Badge>
        </div>
        <p className="text-2xl font-bold tracking-tight text-foreground">{value.toLocaleString()}</p>
        <p className="text-xs text-muted-foreground mt-1 font-medium">{title}</p>
      </CardContent>
    </Card>
  )
}

function ColumnChip({ name, selected, onToggle }: { name: string; selected: boolean; onToggle: () => void }) {
  return (
    <button
      onClick={onToggle}
      className={cn(
        'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-full text-xs font-medium transition-all duration-200 border',
        selected
          ? 'bg-primary text-primary-foreground border-primary shadow-sm'
          : 'bg-secondary text-secondary-foreground border-border hover:bg-muted'
      )}
    >
      {selected && <FiCheck className="h-3 w-3" />}
      {name}
    </button>
  )
}

function LoadingSkeleton() {
  return (
    <div className="space-y-6 p-6">
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[1, 2, 3, 4].map(i => (
          <Card key={i} className="glass-card">
            <CardContent className="p-5 space-y-3">
              <Skeleton className="h-8 w-8 rounded-lg" />
              <Skeleton className="h-8 w-20" />
              <Skeleton className="h-3 w-24" />
            </CardContent>
          </Card>
        ))}
      </div>
      <Card className="glass-card">
        <CardHeader>
          <Skeleton className="h-5 w-32" />
        </CardHeader>
        <CardContent className="space-y-3">
          {[1, 2, 3, 4, 5].map(i => (
            <Skeleton key={i} className="h-10 w-full" />
          ))}
        </CardContent>
      </Card>
    </div>
  )
}

// ---------- Main Page ----------

export default function Page() {
  // View state
  const [view, setView] = useState<'upload' | 'results'>('upload')
  const [sampleMode, setSampleMode] = useState(false)

  // File state
  const [file, setFile] = useState<File | null>(null)
  const [dragOver, setDragOver] = useState(false)
  const [previewHeaders, setPreviewHeaders] = useState<string[]>([])
  const [previewRows, setPreviewRows] = useState<string[][]>([])
  const [totalRowCount, setTotalRowCount] = useState(0)
  const [selectedColumns, setSelectedColumns] = useState<Set<string>>(new Set())

  // Processing state
  const [processing, setProcessing] = useState(false)
  const [progressValue, setProgressValue] = useState(0)
  const [progressLabel, setProgressLabel] = useState('')
  const [statusMessage, setStatusMessage] = useState('')
  const [errorMessage, setErrorMessage] = useState('')

  // Results state
  const [agentResult, setAgentResult] = useState<AgentResult | null>(null)
  const [artifactFiles, setArtifactFiles] = useState<ArtifactFile[]>([])
  const [activeAgentId, setActiveAgentId] = useState<string | null>(null)

  // Error pagination
  const [errorPage, setErrorPage] = useState(0)
  const errorsPerPage = 10

  // Clean data pagination
  const [cleanPage, setCleanPage] = useState(0)
  const cleanPerPage = 20

  const fileInputRef = useRef<HTMLInputElement>(null)

  // ---------- Data for current mode ----------

  const displayResult: AgentResult | null = sampleMode
    ? {
        summary: SAMPLE_SUMMARY,
        errors: SAMPLE_ERRORS,
        clean_data: SAMPLE_CLEAN_DATA,
        column_headers: SAMPLE_HEADERS,
        columns_modified: SAMPLE_COLUMNS_MODIFIED,
      }
    : agentResult

  // ---------- File handling ----------

  const processFile = useCallback((f: File) => {
    setErrorMessage('')
    setStatusMessage('')

    const ext = f.name.split('.').pop()?.toLowerCase()
    if (ext !== 'csv' && ext !== 'xlsx') {
      setErrorMessage('Only .csv and .xlsx files are supported.')
      return
    }
    if (f.size > 50 * 1024 * 1024) {
      setErrorMessage('File size exceeds 50MB limit.')
      return
    }

    setFile(f)

    if (ext === 'csv') {
      const reader = new FileReader()
      reader.onload = (e) => {
        const text = e.target?.result as string
        if (!text) return
        const { headers, rows } = parseCSV(text)
        setPreviewHeaders(headers)
        setPreviewRows(rows.slice(0, 15))
        setTotalRowCount(rows.length)
        setSelectedColumns(new Set(headers))
      }
      reader.readAsText(f)
    } else {
      // For XLSX we can't parse client-side without a library; show file info only
      setPreviewHeaders([])
      setPreviewRows([])
      setTotalRowCount(0)
      setSelectedColumns(new Set())
      setStatusMessage('XLSX file detected. Preview not available for Excel files. The agent will process the file directly.')
    }
  }, [])

  const handleDrop = useCallback((e: React.DragEvent) => {
    e.preventDefault()
    setDragOver(false)
    const droppedFile = e.dataTransfer.files[0]
    if (droppedFile) processFile(droppedFile)
  }, [processFile])

  const handleFileInput = useCallback((e: React.ChangeEvent<HTMLInputElement>) => {
    const selectedFile = e.target.files?.[0]
    if (selectedFile) processFile(selectedFile)
  }, [processFile])

  const toggleColumn = useCallback((col: string) => {
    setSelectedColumns(prev => {
      const next = new Set(prev)
      if (next.has(col)) next.delete(col)
      else next.add(col)
      return next
    })
  }, [])

  // ---------- Agent call ----------

  const handleValidateAndClean = useCallback(async () => {
    if (!file) return
    setProcessing(true)
    setErrorMessage('')
    setProgressValue(10)
    setProgressLabel('Uploading file...')
    setActiveAgentId(AGENT_ID)

    try {
      // Step 1: Upload
      const uploadResult = await uploadFiles(file)
      if (!uploadResult.success || !Array.isArray(uploadResult.asset_ids) || uploadResult.asset_ids.length === 0) {
        setErrorMessage(uploadResult.error || 'File upload failed. Please try again.')
        setProcessing(false)
        setActiveAgentId(null)
        return
      }

      setProgressValue(35)
      setProgressLabel('Analyzing data...')

      // Step 2: Call agent
      const selectedCols = Array.from(selectedColumns)
      const message = `Please validate and clean this uploaded data file. Apply the following: 1) Normalize date formats to ISO 8601, 2) Trim whitespace, 3) Standardize case, 4) Validate data types for all columns. Selected columns to validate: [${selectedCols.join(', ')}]. Return the results as JSON with summary, errors, clean_data, column_headers, and columns_modified fields.`

      setProgressValue(55)
      setProgressLabel('Validating...')

      const result = await callAIAgent(message, AGENT_ID, { assets: uploadResult.asset_ids })

      setProgressValue(80)
      setProgressLabel('Cleaning...')

      if (!result.success) {
        setErrorMessage(result.error || 'Agent returned an error. Please try again.')
        setProcessing(false)
        setActiveAgentId(null)
        return
      }

      // Step 3: Parse response
      const agentData = result?.response?.result
      let parsedData: AgentResult | null = null

      if (agentData && typeof agentData === 'object') {
        if ((agentData as Record<string, unknown>).summary) {
          parsedData = agentData as unknown as AgentResult
        } else if ((agentData as Record<string, unknown>).text && typeof (agentData as Record<string, unknown>).text === 'string') {
          try {
            parsedData = JSON.parse((agentData as Record<string, unknown>).text as string)
          } catch {
            const jsonMatch = ((agentData as Record<string, unknown>).text as string).match(/\{[\s\S]*\}/)
            if (jsonMatch) {
              try { parsedData = JSON.parse(jsonMatch[0]) } catch { /* ignore */ }
            }
          }
        }
      }

      if (!parsedData && typeof result?.response?.result === 'string') {
        try {
          parsedData = JSON.parse(result.response.result)
        } catch {
          const jsonMatch = (result.response.result as string).match(/\{[\s\S]*\}/)
          if (jsonMatch) {
            try { parsedData = JSON.parse(jsonMatch[0]) } catch { /* ignore */ }
          }
        }
      }

      if (!parsedData && result.raw_response) {
        try {
          const raw = JSON.parse(result.raw_response)
          if (raw.summary) parsedData = raw
        } catch { /* ignore */ }
      }

      // Safely build validated result
      const validResult: AgentResult = {
        summary: {
          total_rows: parsedData?.summary?.total_rows ?? 0,
          rows_cleaned: parsedData?.summary?.rows_cleaned ?? 0,
          rows_flagged: parsedData?.summary?.rows_flagged ?? 0,
          rows_removed: parsedData?.summary?.rows_removed ?? 0,
        },
        errors: Array.isArray(parsedData?.errors) ? parsedData.errors : [],
        clean_data: Array.isArray(parsedData?.clean_data) ? parsedData.clean_data : [],
        column_headers: Array.isArray(parsedData?.column_headers) ? parsedData.column_headers : [],
        columns_modified: Array.isArray(parsedData?.columns_modified) ? parsedData.columns_modified : [],
      }

      setAgentResult(validResult)

      // Module outputs for downloads
      const files = Array.isArray(result?.module_outputs?.artifact_files)
        ? result.module_outputs!.artifact_files as ArtifactFile[]
        : []
      setArtifactFiles(files)

      setProgressValue(100)
      setProgressLabel('Complete')
      setView('results')
    } catch (err) {
      setErrorMessage(err instanceof Error ? err.message : 'An unexpected error occurred.')
    } finally {
      setProcessing(false)
      setActiveAgentId(null)
    }
  }, [file, selectedColumns])

  // ---------- CSV export fallback ----------

  const exportCSV = useCallback(() => {
    if (!displayResult) return
    const headers = Array.isArray(displayResult.column_headers) ? displayResult.column_headers : []
    const data = Array.isArray(displayResult.clean_data) ? displayResult.clean_data : []
    if (headers.length === 0 && data.length === 0) return

    const effectiveHeaders = headers.length > 0 ? headers : (data.length > 0 ? Object.keys(data[0]) : [])
    const csvLines = [effectiveHeaders.join(',')]
    data.forEach(row => {
      const line = effectiveHeaders.map(h => {
        const val = (row as Record<string, unknown>)?.[h]
        const str = val != null ? String(val) : ''
        return str.includes(',') ? `"${str}"` : str
      }).join(',')
      csvLines.push(line)
    })

    const blob = new Blob([csvLines.join('\n')], { type: 'text/csv;charset=utf-8;' })
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url
    a.download = 'clean_data.csv'
    a.click()
    URL.revokeObjectURL(url)
  }, [displayResult])

  // ---------- Reset ----------

  const handleReset = useCallback(() => {
    setView('upload')
    setFile(null)
    setPreviewHeaders([])
    setPreviewRows([])
    setTotalRowCount(0)
    setSelectedColumns(new Set())
    setProcessing(false)
    setProgressValue(0)
    setProgressLabel('')
    setStatusMessage('')
    setErrorMessage('')
    setAgentResult(null)
    setArtifactFiles([])
    setErrorPage(0)
    setCleanPage(0)
    if (fileInputRef.current) fileInputRef.current.value = ''
  }, [])

  // ---------- Paginated data ----------

  const paginatedErrors = useMemo(() => {
    const errors = displayResult?.errors ?? []
    const start = errorPage * errorsPerPage
    return errors.slice(start, start + errorsPerPage)
  }, [displayResult, errorPage])

  const totalErrorPages = useMemo(() => {
    const count = displayResult?.errors?.length ?? 0
    return Math.max(1, Math.ceil(count / errorsPerPage))
  }, [displayResult])

  const paginatedClean = useMemo(() => {
    const data = displayResult?.clean_data ?? []
    const start = cleanPage * cleanPerPage
    return data.slice(start, start + cleanPerPage)
  }, [displayResult, cleanPage])

  const totalCleanPages = useMemo(() => {
    const count = displayResult?.clean_data?.length ?? 0
    return Math.max(1, Math.ceil(count / cleanPerPage))
  }, [displayResult])

  const effectiveCleanHeaders = useMemo(() => {
    if (!displayResult) return []
    const headers = Array.isArray(displayResult.column_headers) ? displayResult.column_headers : []
    if (headers.length > 0) return headers
    const data = Array.isArray(displayResult.clean_data) ? displayResult.clean_data : []
    if (data.length > 0) return Object.keys(data[0])
    return []
  }, [displayResult])

  const modifiedSet = useMemo(() => {
    if (!displayResult) return new Set<string>()
    return new Set(Array.isArray(displayResult.columns_modified) ? displayResult.columns_modified : [])
  }, [displayResult])

  // ---------- Render ----------

  return (
    <ErrorBoundary>
      <TooltipProvider>
        <div className="min-h-screen bg-background text-foreground">
          {/* Header */}
          <header className="sticky top-0 z-30 border-b border-border bg-background/80 backdrop-blur-md">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 h-16 flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="w-9 h-9 rounded-xl bg-primary flex items-center justify-center shadow-sm">
                  <FiCheck className="h-5 w-5 text-primary-foreground" />
                </div>
                <div>
                  <h1 className="text-lg font-bold tracking-tight text-foreground">DataClean AI</h1>
                  <p className="text-xs text-muted-foreground -mt-0.5">Automated Data Validation</p>
                </div>
              </div>
              <div className="flex items-center gap-4">
                <div className="flex items-center gap-2">
                  <Label htmlFor="sample-toggle" className="text-xs text-muted-foreground cursor-pointer">Sample Data</Label>
                  <Switch
                    id="sample-toggle"
                    checked={sampleMode}
                    onCheckedChange={(checked) => {
                      setSampleMode(checked)
                      if (checked) setView('results')
                    }}
                  />
                </div>
                {view === 'results' && !sampleMode && (
                  <Button variant="outline" size="sm" onClick={handleReset} className="gap-1.5">
                    <FiRefreshCw className="h-3.5 w-3.5" />
                    New Upload
                  </Button>
                )}
              </div>
            </div>
          </header>

          <main className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
            {/* Upload View */}
            {view === 'upload' && !sampleMode && (
              <div className="space-y-6">
                {/* File Drop Zone */}
                <Card className="glass-card">
                  <CardContent className="p-0">
                    <div
                      onDragOver={(e) => { e.preventDefault(); setDragOver(true) }}
                      onDragLeave={() => setDragOver(false)}
                      onDrop={handleDrop}
                      onClick={() => fileInputRef.current?.click()}
                      className={cn(
                        'relative flex flex-col items-center justify-center p-12 rounded-[0.875rem] border-2 border-dashed cursor-pointer transition-all duration-300',
                        dragOver
                          ? 'border-primary bg-primary/5 shadow-lg shadow-primary/10'
                          : file
                            ? 'border-primary/40 bg-primary/[0.02]'
                            : 'border-border hover:border-primary/40 hover:bg-muted/30'
                      )}
                    >
                      <input
                        ref={fileInputRef}
                        type="file"
                        accept=".csv,.xlsx"
                        onChange={handleFileInput}
                        className="hidden"
                      />

                      {!file ? (
                        <>
                          <div className="w-16 h-16 rounded-2xl bg-primary/10 flex items-center justify-center mb-4">
                            <FiUpload className="h-7 w-7 text-primary" />
                          </div>
                          <p className="text-base font-semibold text-foreground mb-1">Drop your data file here</p>
                          <p className="text-sm text-muted-foreground mb-3">or click to browse your files</p>
                          <div className="flex items-center gap-2">
                            <Badge variant="outline" className="text-xs">.CSV</Badge>
                            <Badge variant="outline" className="text-xs">.XLSX</Badge>
                            <span className="text-xs text-muted-foreground">Max 50MB</span>
                          </div>
                        </>
                      ) : (
                        <div className="flex items-center gap-4" onClick={(e) => e.stopPropagation()}>
                          <div className="w-12 h-12 rounded-xl bg-primary/10 flex items-center justify-center">
                            <FiFile className="h-6 w-6 text-primary" />
                          </div>
                          <div className="text-left">
                            <p className="text-sm font-semibold text-foreground">{file.name}</p>
                            <p className="text-xs text-muted-foreground">
                              {(file.size / 1024).toFixed(1)} KB
                              {totalRowCount > 0 && ` | ${totalRowCount.toLocaleString()} rows`}
                            </p>
                          </div>
                          <Button
                            variant="ghost"
                            size="sm"
                            onClick={(e) => {
                              e.stopPropagation()
                              setFile(null)
                              setPreviewHeaders([])
                              setPreviewRows([])
                              setTotalRowCount(0)
                              setSelectedColumns(new Set())
                              setStatusMessage('')
                              setErrorMessage('')
                              if (fileInputRef.current) fileInputRef.current.value = ''
                            }}
                            className="text-muted-foreground hover:text-destructive"
                          >
                            <FiX className="h-4 w-4" />
                          </Button>
                        </div>
                      )}
                    </div>
                  </CardContent>
                </Card>

                {/* Status / Error messages */}
                {statusMessage && (
                  <div className="flex items-center gap-2 p-3 rounded-lg bg-sky-50 border border-sky-200 text-sky-800 text-sm">
                    <FiInfo className="h-4 w-4 flex-shrink-0" />
                    <span>{statusMessage}</span>
                  </div>
                )}
                {errorMessage && !processing && (
                  <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
                    <FiAlertCircle className="h-4 w-4 flex-shrink-0" />
                    <span>{errorMessage}</span>
                  </div>
                )}

                {/* Raw Data Preview */}
                {previewHeaders.length > 0 && (
                  <Card className="glass-card">
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between">
                        <CardTitle className="text-base">Raw Data Preview</CardTitle>
                        <Badge variant="secondary" className="text-xs font-mono">
                          {totalRowCount.toLocaleString()} rows | {previewHeaders.length} columns
                        </Badge>
                      </div>
                      <CardDescription className="text-xs">Showing first 15 rows of your data</CardDescription>
                    </CardHeader>
                    <CardContent className="p-0">
                      <ScrollArea className="w-full" style={{ maxHeight: '400px' }}>
                        <div className="overflow-x-auto">
                          <Table>
                            <TableHeader>
                              <TableRow>
                                <TableHead className="text-xs font-semibold w-12 text-center">#</TableHead>
                                {previewHeaders.map((h, i) => (
                                  <TableHead key={i} className="text-xs font-semibold whitespace-nowrap">{h}</TableHead>
                                ))}
                              </TableRow>
                            </TableHeader>
                            <TableBody>
                              {previewRows.map((row, ri) => (
                                <TableRow key={ri}>
                                  <TableCell className="text-xs text-muted-foreground text-center font-mono">{ri + 1}</TableCell>
                                  {row.map((cell, ci) => (
                                    <TableCell key={ci} className="text-xs whitespace-nowrap max-w-[200px] truncate">{cell}</TableCell>
                                  ))}
                                </TableRow>
                              ))}
                            </TableBody>
                          </Table>
                        </div>
                      </ScrollArea>
                    </CardContent>
                  </Card>
                )}

                {/* Column Selector */}
                {previewHeaders.length > 0 && (
                  <Card className="glass-card">
                    <CardHeader className="pb-3">
                      <div className="flex items-center justify-between">
                        <div>
                          <CardTitle className="text-base">Columns to Validate</CardTitle>
                          <CardDescription className="text-xs">Select which columns the agent should validate and clean</CardDescription>
                        </div>
                        <div className="flex gap-2">
                          <Button variant="ghost" size="sm" className="text-xs" onClick={() => setSelectedColumns(new Set(previewHeaders))}>
                            Select All
                          </Button>
                          <Button variant="ghost" size="sm" className="text-xs" onClick={() => setSelectedColumns(new Set())}>
                            Clear
                          </Button>
                        </div>
                      </div>
                    </CardHeader>
                    <CardContent>
                      <div className="flex flex-wrap gap-2">
                        {previewHeaders.map((col) => (
                          <ColumnChip
                            key={col}
                            name={col}
                            selected={selectedColumns.has(col)}
                            onToggle={() => toggleColumn(col)}
                          />
                        ))}
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Processing Progress */}
                {processing && (
                  <Card className="glass-card">
                    <CardContent className="p-6">
                      <div className="space-y-3">
                        <div className="flex items-center justify-between">
                          <p className="text-sm font-medium text-foreground">{progressLabel}</p>
                          <span className="text-xs font-mono text-muted-foreground">{progressValue}%</span>
                        </div>
                        <Progress value={progressValue} className="h-2" />
                        <p className="text-xs text-muted-foreground">The agent is processing your data. This may take a moment for large files.</p>
                      </div>
                    </CardContent>
                  </Card>
                )}

                {/* Validate CTA */}
                {file && !processing && (
                  <div className="flex justify-center">
                    <Button
                      size="lg"
                      onClick={handleValidateAndClean}
                      disabled={processing || (previewHeaders.length > 0 && selectedColumns.size === 0)}
                      className="gap-2 px-8 shadow-lg shadow-primary/20"
                    >
                      <FiCheck className="h-4 w-4" />
                      Validate &amp; Clean Data
                    </Button>
                  </div>
                )}

                {/* Empty state guidance */}
                {!file && !processing && (
                  <Card className="glass-card border-dashed">
                    <CardContent className="p-8 text-center">
                      <p className="text-sm text-muted-foreground max-w-md mx-auto">
                        Upload a CSV or XLSX file to get started. DataClean AI will automatically validate data types, normalize formats, trim whitespace, standardize casing, and flag or fix errors in your dataset.
                      </p>
                    </CardContent>
                  </Card>
                )}
              </div>
            )}

            {/* Results View */}
            {(view === 'results' || sampleMode) && (
              <div className="space-y-6">
                {/* If processing, show skeleton */}
                {processing && <LoadingSkeleton />}

                {/* Results content */}
                {!processing && displayResult && (
                  <>
                    {/* Summary Stat Cards */}
                    <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                      <StatCard
                        title="Total Rows"
                        value={displayResult.summary?.total_rows ?? 0}
                        total={displayResult.summary?.total_rows ?? 1}
                        icon={<FiFile className="h-5 w-5 text-primary" />}
                        color="bg-primary/10"
                      />
                      <StatCard
                        title="Rows Cleaned"
                        value={displayResult.summary?.rows_cleaned ?? 0}
                        total={displayResult.summary?.total_rows ?? 1}
                        icon={<FiCheck className="h-5 w-5 text-emerald-600" />}
                        color="bg-emerald-100"
                      />
                      <StatCard
                        title="Rows Flagged"
                        value={displayResult.summary?.rows_flagged ?? 0}
                        total={displayResult.summary?.total_rows ?? 1}
                        icon={<FiAlertTriangle className="h-5 w-5 text-amber-600" />}
                        color="bg-amber-100"
                      />
                      <StatCard
                        title="Rows Removed"
                        value={displayResult.summary?.rows_removed ?? 0}
                        total={displayResult.summary?.total_rows ?? 1}
                        icon={<FiTrash2 className="h-5 w-5 text-red-600" />}
                        color="bg-red-100"
                      />
                    </div>

                    {/* Tabs for errors + clean data */}
                    <Tabs defaultValue="errors" className="space-y-4">
                      <TabsList className="bg-muted/50 p-1">
                        <TabsTrigger value="errors" className="gap-1.5 text-sm">
                          <FiAlertCircle className="h-3.5 w-3.5" />
                          Error Log
                          {(displayResult.errors?.length ?? 0) > 0 && (
                            <Badge variant="secondary" className="ml-1 text-xs px-1.5 py-0">{displayResult.errors.length}</Badge>
                          )}
                        </TabsTrigger>
                        <TabsTrigger value="clean" className="gap-1.5 text-sm">
                          <FiCheck className="h-3.5 w-3.5" />
                          Clean Data
                          {(displayResult.clean_data?.length ?? 0) > 0 && (
                            <Badge variant="secondary" className="ml-1 text-xs px-1.5 py-0">{displayResult.clean_data.length}</Badge>
                          )}
                        </TabsTrigger>
                        {Array.isArray(displayResult.columns_modified) && displayResult.columns_modified.length > 0 && (
                          <TabsTrigger value="modified" className="gap-1.5 text-sm">
                            <FiRefreshCw className="h-3.5 w-3.5" />
                            Modified Columns
                          </TabsTrigger>
                        )}
                      </TabsList>

                      {/* Error Log Tab */}
                      <TabsContent value="errors">
                        <Card className="glass-card">
                          <CardHeader className="pb-3">
                            <CardTitle className="text-base">Validation Errors &amp; Actions</CardTitle>
                            <CardDescription className="text-xs">
                              Issues found during validation with actions taken by the agent
                            </CardDescription>
                          </CardHeader>
                          <CardContent className="p-0">
                            {(displayResult.errors?.length ?? 0) === 0 ? (
                              <div className="p-8 text-center">
                                <div className="w-12 h-12 rounded-full bg-emerald-100 flex items-center justify-center mx-auto mb-3">
                                  <FiCheck className="h-6 w-6 text-emerald-600" />
                                </div>
                                <p className="text-sm font-medium text-foreground">No errors found</p>
                                <p className="text-xs text-muted-foreground mt-1">Your data passed all validation checks.</p>
                              </div>
                            ) : (
                              <>
                                <ScrollArea className="w-full">
                                  <div className="overflow-x-auto">
                                    <Table>
                                      <TableHeader>
                                        <TableRow>
                                          <TableHead className="text-xs font-semibold w-16">Row #</TableHead>
                                          <TableHead className="text-xs font-semibold w-28">Column</TableHead>
                                          <TableHead className="text-xs font-semibold">Issue</TableHead>
                                          <TableHead className="text-xs font-semibold w-24">Severity</TableHead>
                                          <TableHead className="text-xs font-semibold">Action Taken</TableHead>
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {paginatedErrors.map((err, idx) => (
                                          <TableRow key={idx}>
                                            <TableCell className="text-xs font-mono text-muted-foreground">{err?.row_number ?? '-'}</TableCell>
                                            <TableCell className="text-xs font-mono font-medium">{err?.column ?? '-'}</TableCell>
                                            <TableCell className="text-xs">
                                              <div className="flex items-start gap-2">
                                                <SeverityIcon severity={err?.severity ?? 'info'} />
                                                <span>{err?.issue ?? '-'}</span>
                                              </div>
                                            </TableCell>
                                            <TableCell><SeverityBadge severity={err?.severity ?? 'info'} /></TableCell>
                                            <TableCell className="text-xs text-muted-foreground">{err?.action_taken ?? '-'}</TableCell>
                                          </TableRow>
                                        ))}
                                      </TableBody>
                                    </Table>
                                  </div>
                                </ScrollArea>
                                {totalErrorPages > 1 && (
                                  <div className="flex items-center justify-between px-4 py-3 border-t border-border">
                                    <p className="text-xs text-muted-foreground">
                                      Page {errorPage + 1} of {totalErrorPages} ({displayResult.errors.length} total errors)
                                    </p>
                                    <div className="flex gap-1">
                                      <Button variant="outline" size="sm" disabled={errorPage === 0} onClick={() => setErrorPage(p => p - 1)}>Previous</Button>
                                      <Button variant="outline" size="sm" disabled={errorPage >= totalErrorPages - 1} onClick={() => setErrorPage(p => p + 1)}>Next</Button>
                                    </div>
                                  </div>
                                )}
                              </>
                            )}
                          </CardContent>
                        </Card>
                      </TabsContent>

                      {/* Clean Data Tab */}
                      <TabsContent value="clean">
                        <Card className="glass-card">
                          <CardHeader className="pb-3">
                            <div className="flex items-center justify-between">
                              <div>
                                <CardTitle className="text-base">Clean Data Preview</CardTitle>
                                <CardDescription className="text-xs">
                                  Validated and cleaned dataset ready for use
                                  {modifiedSet.size > 0 && ' | Highlighted columns were modified'}
                                </CardDescription>
                              </div>
                            </div>
                          </CardHeader>
                          <CardContent className="p-0">
                            {(displayResult.clean_data?.length ?? 0) === 0 ? (
                              <div className="p-8 text-center">
                                <p className="text-sm text-muted-foreground">No clean data available.</p>
                              </div>
                            ) : (
                              <>
                                <ScrollArea className="w-full" style={{ maxHeight: '500px' }}>
                                  <div className="overflow-x-auto">
                                    <Table>
                                      <TableHeader>
                                        <TableRow>
                                          <TableHead className="text-xs font-semibold w-12 text-center">#</TableHead>
                                          {effectiveCleanHeaders.map((h, i) => (
                                            <TableHead
                                              key={i}
                                              className={cn(
                                                'text-xs font-semibold whitespace-nowrap',
                                                modifiedSet.has(h) && 'bg-primary/10 text-primary'
                                              )}
                                            >
                                              <div className="flex items-center gap-1">
                                                {h}
                                                {modifiedSet.has(h) && (
                                                  <Tooltip>
                                                    <TooltipTrigger asChild>
                                                      <span><FiRefreshCw className="h-3 w-3 text-primary" /></span>
                                                    </TooltipTrigger>
                                                    <TooltipContent><p className="text-xs">This column was modified</p></TooltipContent>
                                                  </Tooltip>
                                                )}
                                              </div>
                                            </TableHead>
                                          ))}
                                        </TableRow>
                                      </TableHeader>
                                      <TableBody>
                                        {paginatedClean.map((row, ri) => (
                                          <TableRow key={ri}>
                                            <TableCell className="text-xs text-muted-foreground text-center font-mono">
                                              {cleanPage * cleanPerPage + ri + 1}
                                            </TableCell>
                                            {effectiveCleanHeaders.map((h, ci) => {
                                              const val = (row as Record<string, unknown>)?.[h]
                                              return (
                                                <TableCell
                                                  key={ci}
                                                  className={cn(
                                                    'text-xs whitespace-nowrap max-w-[200px] truncate',
                                                    modifiedSet.has(h) && 'bg-primary/[0.03]'
                                                  )}
                                                >
                                                  {val != null ? String(val) : ''}
                                                </TableCell>
                                              )
                                            })}
                                          </TableRow>
                                        ))}
                                      </TableBody>
                                    </Table>
                                  </div>
                                </ScrollArea>
                                {totalCleanPages > 1 && (
                                  <div className="flex items-center justify-between px-4 py-3 border-t border-border">
                                    <p className="text-xs text-muted-foreground">
                                      Page {cleanPage + 1} of {totalCleanPages} ({displayResult.clean_data.length} rows)
                                    </p>
                                    <div className="flex gap-1">
                                      <Button variant="outline" size="sm" disabled={cleanPage === 0} onClick={() => setCleanPage(p => p - 1)}>Previous</Button>
                                      <Button variant="outline" size="sm" disabled={cleanPage >= totalCleanPages - 1} onClick={() => setCleanPage(p => p + 1)}>Next</Button>
                                    </div>
                                  </div>
                                )}
                              </>
                            )}
                          </CardContent>
                        </Card>
                      </TabsContent>

                      {/* Modified Columns Tab */}
                      <TabsContent value="modified">
                        <Card className="glass-card">
                          <CardHeader className="pb-3">
                            <CardTitle className="text-base">Modified Columns</CardTitle>
                            <CardDescription className="text-xs">Columns that were changed during the cleaning process</CardDescription>
                          </CardHeader>
                          <CardContent>
                            {(displayResult.columns_modified?.length ?? 0) === 0 ? (
                              <p className="text-sm text-muted-foreground text-center py-4">No columns were modified.</p>
                            ) : (
                              <div className="flex flex-wrap gap-2">
                                {Array.isArray(displayResult.columns_modified) && displayResult.columns_modified.map((col, i) => (
                                  <Badge key={i} className="bg-primary/10 text-primary border-primary/20 gap-1.5 px-3 py-1.5">
                                    <FiRefreshCw className="h-3 w-3" />
                                    {col}
                                  </Badge>
                                ))}
                              </div>
                            )}
                          </CardContent>
                        </Card>
                      </TabsContent>
                    </Tabs>

                    {/* Download Section */}
                    <Card className="glass-card">
                      <CardContent className="p-5">
                        <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
                          <div>
                            <p className="text-sm font-semibold text-foreground">Download Clean Dataset</p>
                            <p className="text-xs text-muted-foreground mt-0.5">Export the validated and cleaned data</p>
                          </div>
                          <div className="flex items-center gap-2 flex-wrap">
                            {/* Artifact file downloads */}
                            {Array.isArray(artifactFiles) && artifactFiles.length > 0 && artifactFiles.map((af, i) => (
                              <a key={i} href={af?.file_url ?? '#'} target="_blank" rel="noopener noreferrer" download>
                                <Button variant="default" size="sm" className="gap-1.5">
                                  <FiDownload className="h-3.5 w-3.5" />
                                  {af?.name ? af.name : af?.format_type ? `Download ${af.format_type.toUpperCase()}` : `Download File ${i + 1}`}
                                </Button>
                              </a>
                            ))}

                            {/* Client-side CSV export */}
                            <Button variant="outline" size="sm" className="gap-1.5" onClick={exportCSV} disabled={(displayResult.clean_data?.length ?? 0) === 0}>
                              <FiDownload className="h-3.5 w-3.5" />
                              Export CSV
                            </Button>

                            {!sampleMode && (
                              <Button variant="ghost" size="sm" className="gap-1.5" onClick={handleReset}>
                                <FiRefreshCw className="h-3.5 w-3.5" />
                                New Upload
                              </Button>
                            )}
                          </div>
                        </div>
                      </CardContent>
                    </Card>
                  </>
                )}

                {/* No results yet (switched to results view but no data and not sample) */}
                {!processing && !displayResult && !sampleMode && (
                  <Card className="glass-card">
                    <CardContent className="p-12 text-center">
                      <div className="w-16 h-16 rounded-2xl bg-muted flex items-center justify-center mx-auto mb-4">
                        <FiFile className="h-7 w-7 text-muted-foreground" />
                      </div>
                      <p className="text-sm font-medium text-foreground mb-1">No results yet</p>
                      <p className="text-xs text-muted-foreground mb-4">Upload and validate a data file to see results here.</p>
                      <Button variant="outline" size="sm" onClick={handleReset} className="gap-1.5">
                        <FiUpload className="h-3.5 w-3.5" />
                        Go to Upload
                      </Button>
                    </CardContent>
                  </Card>
                )}

                {/* Error message on results page */}
                {errorMessage && !processing && (
                  <div className="flex items-center gap-2 p-3 rounded-lg bg-red-50 border border-red-200 text-red-800 text-sm">
                    <FiAlertCircle className="h-4 w-4 flex-shrink-0" />
                    <span>{errorMessage}</span>
                    <Button variant="ghost" size="sm" className="ml-auto text-red-800 hover:text-red-900" onClick={handleReset}>
                      Retry
                    </Button>
                  </div>
                )}
              </div>
            )}
          </main>

          {/* Agent Info Footer */}
          <footer className="border-t border-border mt-12">
            <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-4">
              <Card className="glass-card">
                <CardContent className="p-4">
                  <div className="flex items-center justify-between">
                    <div className="flex items-center gap-3">
                      <div className={cn(
                        'w-2 h-2 rounded-full',
                        activeAgentId === AGENT_ID ? 'bg-amber-500 animate-pulse' : 'bg-emerald-500'
                      )} />
                      <div>
                        <p className="text-xs font-semibold text-foreground">Data Quality Agent</p>
                        <p className="text-xs text-muted-foreground">
                          {activeAgentId === AGENT_ID ? 'Processing...' : 'Ready'} | Validates, cleans, and standardizes data
                        </p>
                      </div>
                    </div>
                    <Badge variant="outline" className="text-xs font-mono hidden sm:inline-flex">{AGENT_ID.slice(0, 8)}...</Badge>
                  </div>
                </CardContent>
              </Card>
            </div>
          </footer>
        </div>
      </TooltipProvider>
    </ErrorBoundary>
  )
}
