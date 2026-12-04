// SPDX-License-Identifier: Apache-2.0
package egovframework.stempeed.editor;

import com.fasterxml.jackson.databind.ObjectMapper;
import com.fasterxml.jackson.databind.ObjectWriter;
import egovframework.com.cmm.LoginVO;
import egovframework.let.cop.bbs.controller.EgovBBSManageApiController;
import egovframework.let.cop.bbs.dto.request.BbsSearchRequestDTO;
import jakarta.servlet.http.HttpServletRequest;
import java.net.URLDecoder;
import java.nio.charset.StandardCharsets;
import org.springframework.http.CacheControl;
import org.springframework.http.HttpStatus;
import org.springframework.http.MediaType;
import org.springframework.http.ResponseEntity;
import org.springframework.security.core.annotation.AuthenticationPrincipal;
import org.springframework.validation.BindingResult;
import org.springframework.web.bind.annotation.GetMapping;
import org.springframework.web.bind.annotation.ModelAttribute;
import org.springframework.web.bind.annotation.RestController;
import org.springframework.web.server.ResponseStatusException;
import org.springframework.web.util.UriComponentsBuilder;

@RestController
public class StempeedBoardList {
    private final EgovBBSManageApiController board;
    private final ObjectWriter json;

    public StempeedBoardList(EgovBBSManageApiController board, ObjectMapper mapper) {
        this.board = board;
        json = mapper.writer();
    }

    @GetMapping(value = "/board", headers = "X-Stempeed-Board-Text=exact", produces = MediaType.APPLICATION_JSON_VALUE)
    public ResponseEntity<byte[]> list(@ModelAttribute BbsSearchRequestDTO query, BindingResult validation,
            @AuthenticationPrincipal LoginVO user, HttpServletRequest request) throws Exception {
        // The upstream form filter HTML-escapes the bound keyword. SQL binds the original title as a value.
        var keywords = UriComponentsBuilder.newInstance().query(request.getQueryString()).build()
                .getQueryParams().get("searchWrd");
        if (keywords != null) {
            if (keywords.size() != 1) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            String keyword = URLDecoder.decode(keywords.get(0) == null ? "" : keywords.get(0), StandardCharsets.UTF_8);
            if (keyword.length() > 200) throw new ResponseStatusException(HttpStatus.BAD_REQUEST);
            query.setSearchWrd(keyword);
        }
        // Reuse the official public endpoint's binding, access checks, pagination and business response.
        var result = board.selectBoardArticles(query, validation, user);
        return ResponseEntity.ok().contentType(MediaType.APPLICATION_JSON).cacheControl(CacheControl.noStore())
                .varyBy("X-Stempeed-Board-Text").body(json.writeValueAsBytes(result));
    }
}
