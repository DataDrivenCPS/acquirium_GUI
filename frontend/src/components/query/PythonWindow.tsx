import { useState } from 'react'
import Window from '../layout/Window'
import type { PythonResponse, QueryStep } from '../../api/types'
import { useDebouncedPost } from '../../hooks/useDebouncedPost'
import { toRequest } from './steps'
import './PythonWindow.css'

type PythonWindowProps = {
  steps: QueryStep[]
}

// What the copy button is showing right now
type CopyStatus = 'idle' | 'copied' | 'failed'

// The steps as a Python script (POST /api/query/python), updated as they change, with a Copy button
function PythonWindow({steps}: PythonWindowProps) {
  // Asks again whenever the steps change. With no steps there is nothing to ask: null sends nothing (the
  // backend would answer 400).
  const result = useDebouncedPost<PythonResponse>('/api/query/python', steps.length > 0 ? { steps: toRequest(steps) } : null)
  const [copyStatus, setCopyStatus] = useState<CopyStatus>('idle')

  // the code to copy, or null when there is none
  const codeToCopy = steps.length > 0 && result.state === 'ok' ? result.data.python : null

  // copies the code and shows the outcome on the button for 2 s
  async function copy(){
    if(codeToCopy === null) return
    try{
      await navigator.clipboard.writeText(codeToCopy)
      setCopyStatus('copied')
    } catch {
      setCopyStatus('failed')
    }
    setTimeout(() => setCopyStatus('idle'), 2000)
  }

  const copyLabel = { idle: 'Copy', copied: 'Copied to clipboard', failed: 'Copy failed'}[copyStatus]

  // disabled while there is no code, and for the 2 s the outcome shows
  const copyButton = (
    <button type="button" onClick={copy} disabled={codeToCopy === null || copyStatus != 'idle'}> 
      {copyLabel}
    </button>
  )

  return (
    <Window title="Python" area="python" actions={copyButton}>
      {steps.length === 0 ? (
        <p className="muted">Add a step to see the query as Python.</p>
      ) : (
        <> 
        {result.state === 'loading' && <p className="muted">Loading...</p>}
        {result.state === 'error' && <p role="alert" className="text-error">{result.message}</p>} 
        {result.state === 'ok' && <pre>{result.data.python}</pre>}
        </>
      )}
    </Window>
  )
}

export default PythonWindow
