import { Button } from '../../components/ui/button'
import { Sheet, SheetFooter } from '../../components/ui/sheet'

export function AnalysisSheet({
  open,
  onClose,
  onConfirm,
  busy,
  disabled,
  repeat,
  error,
}: {
  open: boolean
  onClose: () => void
  onConfirm: () => void
  busy: boolean
  disabled: boolean
  repeat?: boolean
  error?: string
}) {
  return (
    <Sheet
      title={repeat ? '重新分析参考图？' : '分析这张参考图？'}
      open={open}
      onOpenChange={(v) => {
        if (!v && !busy) onClose()
      }}
    >
      <p>将去除照片元数据后发送给 AI，只分析服饰。分析可能产生费用。</p>
      {repeat && <p>分析成功后会替换当前单品线索，已生成的搭配仍会保留。</p>}
      {error && (
        <p role="alert" className="error">
          {error}
        </p>
      )}
      <SheetFooter>
        <Button variant="outline" disabled={busy} onClick={onClose}>
          暂不分析
        </Button>
        <Button disabled={disabled} onClick={onConfirm}>
          {busy ? '正在提交…' : '确认分析'}
        </Button>
      </SheetFooter>
    </Sheet>
  )
}
