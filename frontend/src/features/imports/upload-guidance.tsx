import type { UseQueryResult } from '@tanstack/react-query'
import { Button } from '../../components/ui/button'
import type { getCapabilities } from '../system/api'

export function UploadGuidance({
  kind,
  capability,
}: {
  kind: 'photos' | 'excel'
  capability: UseQueryResult<Awaited<ReturnType<typeof getCapabilities>>, Error>
}) {
  return (
    <div className="import-guidance">
      {kind === 'photos' ? (
        <>
          <details className="import-help">
            <summary>照片格式与大小限制</summary>
            <p>衣服可平铺或挂拍，鞋子可成双拍。</p>
            <p>JPEG、PNG、WebP、HEIC / HEIF。最多 20 张，单张 ≤ 20 MB，合计 ≤ 200 MB。</p>
          </details>
          <p className="recognition-hint" role={capability.isError ? 'alert' : undefined}>
            {capability.isPending
              ? '正在读取识别配置，请稍候。'
              : capability.isError
                ? '识别配置读取失败，请重试后再上传照片。'
                : capability.data?.recognition === 'fake'
                  ? '模拟识别默认填“上装”，请核对品类。'
                  : capability.data?.recognition === 'configured'
                    ? '上传后将缩略图发给千问识别。'
                    : '未配置识别，请手填品类。'}
            {capability.data &&
              (capability.data.cutout === 'disabled'
                ? '图片在本地转换，不去背景。'
                : '本地转换图片并去背景。')}
          </p>
          {capability.isError && (
            <Button
              variant="outline"
              disabled={capability.isFetching}
              onClick={() => void capability.refetch()}
            >
              重试读取识别配置
            </Button>
          )}
        </>
      ) : (
        <>
          <p>每行一件，图片和品类必填。已有标签会保留。</p>
          <a className="button button-outline" href="/api/v1/imports/template" download>
            下载 Excel 模板（含可替换示例）
          </a>
          <details className="import-help">
            <summary>如何填写模板和放置图片？</summary>
            <div className="excel-guide">
              <div>
                <span>图片列</span>
                <div>图片完整放在本行内</div>
              </div>
              <div>
                <span>品类列</span>
                <div>填写单品品类</div>
              </div>
            </div>
            <p>支持 v1、v2 模板，最多 100 行、50 MB。</p>
            <p>
              用浮动图片，左上角对准图片列，调高行高放下整张图。不支持“置于单元格”、公式或外链。
            </p>
          </details>
        </>
      )}
    </div>
  )
}
