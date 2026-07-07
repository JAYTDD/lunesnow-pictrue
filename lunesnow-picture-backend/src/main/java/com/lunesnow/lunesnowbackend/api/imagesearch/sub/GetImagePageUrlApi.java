package com.lunesnow.lunesnowbackend.api.imagesearch.sub;

import cn.hutool.core.util.StrUtil;
import cn.hutool.core.util.URLUtil;
import cn.hutool.http.HttpRequest;
import cn.hutool.http.HttpResponse;
import cn.hutool.http.HttpStatus;
import cn.hutool.json.JSONUtil;
import com.lunesnow.lunesnowbackend.exception.BusinessException;
import com.lunesnow.lunesnowbackend.exception.ErrorCode;
import lombok.extern.slf4j.Slf4j;

import java.nio.charset.StandardCharsets;
import java.util.HashMap;
import java.util.Map;

/**
 * 获取以图搜图页面地址（step 1）
 */
@Slf4j
public class GetImagePageUrlApi {

    private static final String USER_AGENT = "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";

    private static final int MAX_RETRY = 3;

    /**
     * 获取以图搜图页面地址
     *
     * @param imageUrl
     * @return
     */
    public static String getImagePageUrl(String imageUrl) {
        if (StrUtil.isBlank(imageUrl)) {
            throw new BusinessException(ErrorCode.PARAMS_ERROR, "图片地址不能为空");
        }

        // 1. 准备请求参数
        Map<String, Object> formData = new HashMap<>();
        formData.put("image", imageUrl);
        formData.put("tn", "pc");
        formData.put("from", "pc");
        formData.put("image_source", "PC_UPLOAD_URL");

        // 获取当前时间戳
        long uptime = System.currentTimeMillis();
        // 请求地址
        String url = "https://graph.baidu.com/upload?uptime=" + uptime;

        log.info("开始以图搜图，图片地址: {}", imageUrl);
        log.info("请求百度接口: {}", url);

        Exception lastException = null;

        for (int i = 0; i < MAX_RETRY; i++) {
            try {
                log.info("第 {} 次尝试...", i + 1);

                // 2. 发送请求
                HttpResponse httpResponse = HttpRequest.post(url)
                        .form(formData)
                        .header("User-Agent", USER_AGENT)
                        .header("Accept", "application/json, text/plain, */*")
                        .header("Accept-Language", "zh-CN,zh;q=0.9,en;q=0.8")
                        .header("Referer", "https://graph.baidu.com/")
                        .timeout(10000)
                        .execute();

                log.info("百度接口响应状态码: {}", httpResponse.getStatus());

                if (httpResponse.getStatus() != HttpStatus.HTTP_OK) {
                    log.warn("百度接口返回非200状态码: {}", httpResponse.getStatus());
                    lastException = new BusinessException(ErrorCode.OPERATION_ERROR, "接口调用失败，状态码: " + httpResponse.getStatus());
                    continue;
                }

                // 解析响应
                String body = httpResponse.body();
                log.info("百度接口响应内容: {}", body);

                Map<String, Object> result = JSONUtil.toBean(body, Map.class);

                // 3. 处理响应结果
                if (result == null || !Integer.valueOf(0).equals(result.get("status"))) {
                    log.warn("百度接口返回错误: {}", result);
                    lastException = new BusinessException(ErrorCode.OPERATION_ERROR, "接口返回错误: " + result.get("msg"));
                    continue;
                }

                Map<String, Object> data = (Map<String, Object>) result.get("data");
                if (data == null) {
                    log.warn("百度接口返回数据为空");
                    lastException = new BusinessException(ErrorCode.OPERATION_ERROR, "接口返回数据为空");
                    continue;
                }

                // 对 URL 进行解码
                String rawUrl = (String) data.get("url");
                String sign = (String) data.get("sign");
                log.info("百度接口返回原始URL: {}, sign: {}", rawUrl, sign);

                String searchResultUrl = URLUtil.decode(rawUrl, StandardCharsets.UTF_8);
                log.info("解码后的搜索结果URL: {}", searchResultUrl);

                // 如果 URL 为空
                if (StrUtil.isBlank(searchResultUrl)) {
                    log.warn("百度接口返回URL为空");
                    lastException = new BusinessException(ErrorCode.OPERATION_ERROR, "未返回有效的结果地址");
                    continue;
                }

                return searchResultUrl;

            } catch (BusinessException e) {
                lastException = e;
                log.warn("第 {} 次尝试失败: {}", i + 1, e.getMessage());
            } catch (Exception e) {
                lastException = e;
                log.warn("第 {} 次尝试异常: {}", i + 1, e.getMessage());
            }

            // 重试前等待
            if (i < MAX_RETRY - 1) {
                try {
                    Thread.sleep(1000 * (i + 1));
                } catch (InterruptedException ie) {
                    Thread.currentThread().interrupt();
                    break;
                }
            }
        }

        log.error("调用百度以图搜图接口失败，已重试 {} 次", MAX_RETRY, lastException);
        throw new BusinessException(ErrorCode.OPERATION_ERROR, "搜索失败，请稍后重试");
    }

    public static void main(String[] args) {
        // 测试以图搜图功能
        String imageUrl = "https://example.com/logo.png";
        String searchResultUrl = getImagePageUrl(imageUrl);
        System.out.println("搜索成功，结果 URL：" + searchResultUrl);
    }
}
