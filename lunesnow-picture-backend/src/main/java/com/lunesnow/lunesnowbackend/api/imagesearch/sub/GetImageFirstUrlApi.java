package com.lunesnow.lunesnowbackend.api.imagesearch.sub;

import cn.hutool.core.util.StrUtil;
import com.lunesnow.lunesnowbackend.exception.BusinessException;
import com.lunesnow.lunesnowbackend.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;
import org.jsoup.Jsoup;
import org.jsoup.nodes.Document;
import org.jsoup.nodes.Element;
import org.jsoup.select.Elements;

import java.util.regex.Matcher;
import java.util.regex.Pattern;

/**
 * 获取图片列表接口的 Api（Step 2）
 */
@Slf4j
public class GetImageFirstUrlApi {

    private static final String USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

    /**
     * 获取图片列表页面地址
     *
     * @param url
     * @return
     */
    public static String getImageFirstUrl(String url) {
        if (StrUtil.isBlank(url)) {
            throw new BusinessException(ErrorCode.PARAMS_ERROR, "搜索结果页面地址不能为空");
        }

        log.info("Step 2: 开始解析搜索结果页面，URL: {}", url);

        try {
            // 使用 Jsoup 获取 HTML 内容
            Document document = Jsoup.connect(url)
                    .header("User-Agent", USER_AGENT)
                    .header("Accept", "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8")
                    .header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
                    .timeout(10000)
                    .get();

            log.info("页面加载成功，页面大小: {} bytes", document.html().length());

            // 获取所有 <script> 标签
            Elements scriptElements = document.getElementsByTag("script");
            log.info("找到 {} 个 script 标签", scriptElements.size());

            // 遍历找到包含 `firstUrl` 的脚本内容
            for (Element script : scriptElements) {
                String scriptContent = script.html();
                if (scriptContent.contains("firstUrl")) {
                    log.info("找到包含 firstUrl 的 script 标签");

                    // 尝试多种正则表达式匹配
                    String[] patterns = {
                            "\"firstUrl\"\\s*:\\s*\"(.*?)\"",
                            "firstUrl[\"']?\\s*:\\s*[\"']([^\"']+)[\"']",
                            "firstUrl\\s*=\\s*[\"']([^\"']+)[\"']"
                    };

                    for (String patternStr : patterns) {
                        Pattern pattern = Pattern.compile(patternStr);
                        Matcher matcher = pattern.matcher(scriptContent);
                        if (matcher.find()) {
                            String firstUrl = matcher.group(1);
                            // 处理转义字符
                            firstUrl = firstUrl.replace("\\/", "/").replace("\\u0026", "&");
                            log.info("成功提取 firstUrl: {}", firstUrl);
                            return firstUrl;
                        }
                    }

                    // 如果正则都匹配不到，打印脚本内容帮助调试
                    log.warn("未能通过正则匹配到 firstUrl，脚本内容前500字符: {}",
                            scriptContent.substring(0, Math.min(500, scriptContent.length())));
                }
            }

            // 尝试从 meta 标签或其他位置获取
            Elements metaElements = document.getElementsByTag("meta");
            for (Element meta : metaElements) {
                String content = meta.attr("content");
                if (StrUtil.isNotBlank(content) && content.contains("firstUrl")) {
                    log.info("从 meta 标签找到可能的 firstUrl: {}", content);
                }
            }

            // 打印页面标题和部分 HTML 帮助调试
            log.warn("页面标题: {}", document.title());
            log.warn("页面 HTML 前1000字符: {}", document.html().substring(0, Math.min(1000, document.html().length())));

            throw new BusinessException(ErrorCode.OPERATION_ERROR, "未找到搜索结果地址");

        } catch (BusinessException e) {
            throw e;
        } catch (Exception e) {
            log.error("解析搜索结果页面失败", e);
            throw new BusinessException(ErrorCode.OPERATION_ERROR, "解析搜索结果页面失败: " + e.getMessage());
        }
    }

    public static void main(String[] args) {
        // 请求目标 URL
        String url = "https://graph.baidu.com/s?card_key=&entrance=GENERAL&extUiData[isLogoShow]=1&f=all&isLogoShow=1&session_id=16250747570487381669&sign=1265ce97cd54acd88139901733452612&tpl_from=pc";
        String imageFirstUrl = getImageFirstUrl(url);
        System.out.println("搜索成功，结果 URL：" + imageFirstUrl);
    }
}
