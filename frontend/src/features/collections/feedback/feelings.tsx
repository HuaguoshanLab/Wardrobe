import { Button } from '../../../components/ui/button'
import { labels, type Feedback } from './api'

const titles = { thermal: '冷热感受', comfort: '舒适度', color: '配色满意度' }
type Feeling = keyof typeof titles

export function FeedbackFeelings({
  data,
  onChange,
}: {
  data: Feedback
  onChange: <K extends Feeling>(key: K, value: Feedback[K]) => void
}) {
  return (
    <div className="feedback-feelings">
      {(Object.keys(titles) as Feeling[]).map((key) => (
        <fieldset className="feedback-choices" key={key}>
          <legend>{titles[key]}</legend>
          {data[key] && (
            <div className="feedback-choice-status">
              <Button
                variant="outline"
                className="feedback-clear"
                aria-label={`清除${titles[key]}`}
                onClick={() => onChange(key, null)}
              >
                清除
              </Button>
            </div>
          )}
          <div className="feedback-choice-options">
            {Object.entries(labels[key]).map(([value, label]) => (
              <label key={value}>
                <input
                  type="radio"
                  name={key}
                  checked={data[key] === value}
                  onClick={() => {
                    if (data[key] === value) onChange(key, null)
                  }}
                  onChange={() => onChange(key, value as Feedback[typeof key])}
                />
                <span>{label}</span>
              </label>
            ))}
          </div>
        </fieldset>
      ))}
    </div>
  )
}
